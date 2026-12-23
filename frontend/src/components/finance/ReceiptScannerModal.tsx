// Receipt Scanner modal: capture a receipt photo via Upload/Drag-Drop/Ctrl+V Paste,
// live video-only Webcam, or ephemeral local-LAN QR phone capture; extract fields with
// multimodal AI (or fall back gracefully to manual entry) and save with invoice attached.

import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Loader2,
  RefreshCw,
  Smartphone,
  Split,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { MovementSplit, ReceiptCaptureSession, ScannedReceiptItem } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { cn } from "../ui";
import { MoneyInput } from "./parts";

type CaptureTab = "upload" | "camera" | "qr";

function downscaleDataUrl(dataUrl: string, maxDim = 1600): Promise<string> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve(dataUrl);
            return;
          }
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.85));
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch {
      resolve(dataUrl);
    }
  });
}

function buildSplitsFromItems(
  items: ScannedReceiptItem[],
  totalCents: number,
  fallbackCat: string,
): MovementSplit[] | null {
  if (!items.length || totalCents <= 0) return null;
  const byCat = new Map<string, { amount: number; notes: string[] }>();
  let sum = 0;
  for (const it of items) {
    if (it.amount_cents <= 0) continue;
    const cat = it.category_id || fallbackCat;
    const cur = byCat.get(cat) ?? { amount: 0, notes: [] };
    cur.amount += it.amount_cents;
    if (it.name) cur.notes.push(it.name);
    byCat.set(cat, cur);
    sum += it.amount_cents;
  }
  if (byCat.size < 2 || sum !== totalCents) return null;
  return Array.from(byCat.entries()).map(([category, info]) => ({
    category,
    amount_cents: info.amount,
    note: info.notes.slice(0, 3).join(", ").slice(0, 120),
  }));
}

function extFromDataUrl(dataUrl: string): string {
  if (dataUrl.startsWith("data:application/pdf")) return ".pdf";
  if (dataUrl.startsWith("data:image/png")) return ".png";
  if (dataUrl.startsWith("data:image/webp")) return ".webp";
  return ".jpg";
}

function ensureExt(filename: string, dataUrl: string): string {
  const clean = (filename || "factura").replace(/[^A-Za-z0-9._-]/g, "_").replace(/\.[^.]*$/, "");
  return `${clean || "factura"}${extFromDataUrl(dataUrl)}`;
}

export function ReceiptScannerModal() {
  const open = useFinance((s) => s.receiptScannerOpen);
  const setOpen = useFinance((s) => s.setReceiptScannerOpen);
  const meta = useFinance((s) => s.meta);
  const lastAccountId = useFinance((s) => s.lastAccountId);
  const setLastAccountId = useFinance((s) => s.setLastAccountId);
  const changed = useFinance((s) => s.changed);
  const toast = useApp((s) => s.toast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const qrSessionRef = useRef<string>("");
  const qrGenRef = useRef<number>(0);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [tab, setTab] = useState<CaptureTab>("upload");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [filename, setFilename] = useState("factura.jpg");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<"high" | "medium" | "low" | null>(null);
  const [items, setItems] = useState<ScannedReceiptItem[]>([]);
  const [useSplits, setUseSplits] = useState(false);
  const [attachPhoto, setAttachPhoto] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fxInfo, setFxInfo] = useState<{
    originalCurrency: string;
    originalTotalCents: number;
    originalItems: ScannedReceiptItem[];
    rateApplied?: number;
    missing: boolean;
  } | null>(null);
  const [inlineRate, setInlineRate] = useState("");

  // Camera state
  const [camError, setCamError] = useState<string | null>(null);
  const [camReady, setCamReady] = useState(false);

  // QR state
  const [qrSession, setQrSession] = useState<ReceiptCaptureSession | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);

  // Editable movement form
  const [type, setType] = useState<"gasto" | "ingreso">("gasto");
  const [amount, setAmount] = useState<number | null>(null);
  const [day, setDay] = useState(todayIso());
  const [time, setTime] = useState("");
  const [what, setWhat] = useState("");
  const [category, setCategory] = useState("");
  const [accountId, setAccountId] = useState("");
  const [tagsText, setTagsText] = useState("");

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamReady(false);
  }, []);

  const stopQr = useCallback(() => {
    qrGenRef.current += 1;
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const sid = qrSessionRef.current;
    qrSessionRef.current = "";
    setQrSession(null);
    if (sid) {
      void api.finReceiptCaptureStop(sid).catch(() => {});
    }
  }, []);

  const processImage = useCallback(
    async (rawDataUrl: string, name: string) => {
      stopCamera();
      stopQr();
      setScanError(null);
      setConfidence(null);
      setItems([]);
      setUseSplits(false);
      setAmount(null);
      setWhat("");
      setTime("");
      setDay(todayIso());
      setTagsText("");
      setFxInfo(null);
      setInlineRate("");

      const activeAccounts = (meta?.accounts ?? []).filter((a) => !a.archived);
      const defaultAcc = activeAccounts.some((a) => a.id === lastAccountId) ? lastAccountId : "";
      setAccountId(defaultAcc);

      const isPdf = rawDataUrl.startsWith("data:application/pdf");
      const prepared = isPdf ? rawDataUrl : await downscaleDataUrl(rawDataUrl);
      setImagePreview(prepared);
      setFilename(ensureExt(name, prepared));
      setScanning(true);

      try {
        const res = await api.finReceiptScan(prepared);
        setType(res.type);
        setAmount(res.total_cents > 0 ? res.total_cents : null);
        setDay(res.date || todayIso());
        setTime(res.time || "");
        setWhat(res.merchant || res.notes || "");
        setCategory(res.suggested_category_id || "");
        if (res.suggested_account_id) setAccountId(res.suggested_account_id);
        setTagsText(res.tags.join(", "));
        setItems(res.items || []);
        setConfidence(res.confidence);
        const baseCurr = (meta?.currency || "USD").toUpperCase().trim();
        if (res.original_currency && res.original_currency !== baseCurr) {
          setFxInfo({
            originalCurrency: res.original_currency,
            originalTotalCents: res.original_total_cents ?? res.total_cents,
            originalItems: res.items || [],
            rateApplied: res.fx_rate_applied,
            missing: Boolean(res.fx_missing),
          });
        } else {
          setFxInfo(null);
        }
      } catch (err) {
        setScanError(
          (err as Error).message ||
            "No se pudo leer la factura automáticamente. Podés completar los datos manualmente y guardar la imagen adjunta.",
        );
      } finally {
        setScanning(false);
      }
    },
    [lastAccountId, meta?.accounts, meta?.currency, stopCamera, stopQr],
  );

  const handleClose = useCallback(() => {
    stopCamera();
    stopQr();
    setImagePreview(null);
    setScanning(false);
    setScanError(null);
    setConfidence(null);
    setItems([]);
    setUseSplits(false);
    setFxInfo(null);
    setInlineRate("");
    setCamError(null);
    setQrError(null);
    setTab("upload");
    setOpen(false);
  }, [setOpen, stopCamera, stopQr]);

  // Stop resources when modal closes or unmounts
  useEffect(() => {
    if (!open) {
      stopCamera();
      stopQr();
    }
    return () => {
      stopCamera();
      stopQr();
    };
  }, [open, stopCamera, stopQr]);

  // Global Ctrl+V paste handler while modal is open and waiting for an image
  useEffect(() => {
    if (!open || imagePreview) return;
    const onPaste = (ev: ClipboardEvent) => {
      const clipItems = ev.clipboardData?.items;
      if (!clipItems) return;
      for (const item of Array.from(clipItems)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (!file) continue;
          ev.preventDefault();
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") {
              void processImage(reader.result, file.name || "captura.png");
            }
          };
          reader.readAsDataURL(file);
          return;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, imagePreview, processImage]);

  // Start camera when Camera tab active
  useEffect(() => {
    if (!open || imagePreview || tab !== "camera") {
      stopCamera();
      return;
    }
    let cancelled = false;
    setCamError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError("La cámara no está disponible en este dispositivo.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setCamReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setCamError("No se pudo acceder a la cámara. Verifica permisos o sube la imagen.");
        }
      });
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, imagePreview, tab, stopCamera]);

  const startQrSession = useCallback(async () => {
    stopQr();
    const gen = qrGenRef.current;
    setQrError(null);
    try {
      const session = await api.finReceiptCaptureStart();
      if (qrGenRef.current !== gen) {
        void api.finReceiptCaptureStop(session.sessionId).catch(() => {});
        return;
      }
      qrSessionRef.current = session.sessionId;
      setQrSession(session);
      pollTimerRef.current = setInterval(() => {
        const sid = qrSessionRef.current;
        if (!sid || qrGenRef.current !== gen) return;
        api.finReceiptCapturePoll(sid)
          .then((res) => {
            if (qrGenRef.current !== gen) return;
            if (res.status === "received" && res.dataUrl) {
              stopQr();
              void processImage(res.dataUrl, res.filename || "factura-celular.jpg");
            } else if (res.status === "expired") {
              stopQr();
              setQrError("El código QR expiró. Genera uno nuevo.");
            }
          })
          .catch(() => {});
      }, 1500);
    } catch (err) {
      if (qrGenRef.current === gen) {
        setQrError((err as Error).message || "No se pudo iniciar la captura por QR.");
      }
    }
  }, [processImage, stopQr]);

  // Start QR capture server when QR tab active
  useEffect(() => {
    if (!open || imagePreview || tab !== "qr") {
      stopQr();
      return;
    }
    void startQrSession();
    return () => stopQr();
  }, [open, imagePreview, tab, startQrSession, stopQr]);

  if (!open) return null;

  const ALLOWED_FILE_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "application/pdf",
  ]);
  const handleFile = (file: File | undefined | null) => {
    if (!file) return;
    const isPdfByExt = /\.pdf$/i.test(file.name || "");
    if (!ALLOWED_FILE_TYPES.has(file.type.toLowerCase()) && !isPdfByExt) {
      toast("error", "Selecciona una imagen o PDF válido (JPG, PNG, WebP o PDF).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void processImage(reader.result, file.name || "factura.jpg");
      }
    };
    reader.readAsDataURL(file);
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    void processImage(canvas.toDataURL("image/jpeg", 0.85), "camara-factura.jpg");
  };

  const cats = (meta?.categories ?? []).filter(
    (c) => c.kind === (type === "ingreso" ? "ingreso" : "gasto") && !c.archived,
  );
  const accounts = (meta?.accounts ?? []).filter((a) => !a.archived);
  const candidateSplits = amount ? buildSplitsFromItems(items, amount, category) : null;

  const saveMovement = async () => {
    if (!amount || amount <= 0) {
      toast("error", "Escribe un importe válido antes de guardar.");
      return;
    }
    setSaving(true);
    try {
      const { id } = await api.finNewId();
      const attachments: string[] = [];
      if (attachPhoto && imagePreview) {
        const commaIdx = imagePreview.indexOf(",");
        const base64 = commaIdx !== -1 ? imagePreview.slice(commaIdx + 1) : "";
        if (base64) {
          const uploaded = await api.attachAdd("finanzas", id, filename, base64);
          if (uploaded?.ref) attachments.push(uploaded.ref);
        }
      }

      const tags = Array.from(
        new Set(
          tagsText
            .split(",")
            .map((t) => t.trim().replace(/^#+/, "").trim().toLowerCase())
            .filter(Boolean),
        ),
      );

      const baseCurr = (meta?.currency || "USD").toUpperCase().trim();
      const fxReason =
        fxInfo && !fxInfo.missing && fxInfo.rateApplied
          ? `Original: ${formatMoney(fxInfo.originalTotalCents, fxInfo.originalCurrency)} ${fxInfo.originalCurrency} (tasa ${fxInfo.rateApplied})`
          : undefined;
      await api.finAdd(day, {
        id,
        type,
        amount_cents: amount,
        currency: baseCurr,
        what: what.trim() || "Factura escaneada",
        category: useSplits && candidateSplits ? "" : category,
        account_id: accountId || "",
        time,
        tags,
        ...(fxReason ? { reason: fxReason } : {}),
        ...(useSplits && candidateSplits ? { splits: candidateSplits } : {}),
        ...(items.length > 0
          ? { receipt_items: items.map((it) => ({ name: it.name, amount_cents: it.amount_cents, category: it.category_id })) }
          : {}),
        attachments,
      });

      if (accountId) setLastAccountId(accountId);
      await changed();
      toast("info", "Factura guardada correctamente.");
      handleClose();
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Escanear factura"
      onClose={handleClose}
      width={720}
      footer={
        <>
          <span className="flex-1" />
          <GhostButton onClick={handleClose}>Cancelar</GhostButton>
          {imagePreview && (
            <PrimaryButton disabled={saving || scanning} onClick={() => void saveMovement()}>
              {saving ? "Guardando…" : "Guardar movimiento"}
            </PrimaryButton>
          )}
        </>
      }
    >
      <div className="space-y-4" data-testid="receipt-scanner-modal">
        {!imagePreview ? (
          <>
            <div className="flex gap-1.5" role="tablist" aria-label="Modo de captura">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "upload"}
                onClick={() => setTab("upload")}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px]",
                  tab === "upload" ? "border-accent bg-accent/10 text-text font-medium" : "border-line text-dim hover:bg-hover",
                )}
              >
                <Upload size={14} /> Subir / Pegar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "camera"}
                onClick={() => setTab("camera")}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px]",
                  tab === "camera" ? "border-accent bg-accent/10 text-text font-medium" : "border-line text-dim hover:bg-hover",
                )}
              >
                <Camera size={14} /> Cámara
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "qr"}
                onClick={() => setTab("qr")}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px]",
                  tab === "qr" ? "border-accent bg-accent/10 text-text font-medium" : "border-line text-dim hover:bg-hover",
                )}
              >
                <Smartphone size={14} /> Celular (QR)
              </button>
            </div>

            {tab === "upload" && (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFile(e.dataTransfer.files?.[0]);
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line bg-surface/60 p-8 text-center transition-colors hover:border-accent hover:bg-accent/5"
                data-testid="receipt-dropzone"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent">
                  <ClipboardPaste size={22} />
                </div>
                <div className="text-[13.5px] font-semibold text-text">
                  Sube una imagen, arrástrala aquí o pulsa Ctrl+V
                </div>
                <div className="max-w-sm text-[11.5px] text-faint">
                  Soporta JPG, PNG, WebP y PDF. Se lee con IA si tienes un proveedor configurado; si no, podrás completar los datos y adjuntar la factura igual.
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  className="hidden"
                  data-testid="receipt-file-input"
                  onChange={(e) => handleFile(e.target.files?.[0])}
                />
              </div>
            )}

            {tab === "camera" && (
              <div className="space-y-3 rounded-2xl border border-line bg-surface/60 p-4 text-center">
                {camError ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-300">
                    {camError}
                  </div>
                ) : (
                  <>
                    <div data-theme="dark" className="relative overflow-hidden rounded-xl border border-line bg-black aspect-video flex items-center justify-center">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="h-full w-full object-contain"
                      />
                      {!camReady && (
                        <div className="absolute inset-0 flex items-center justify-center text-[12px] text-dim gap-2">
                          <Loader2 size={16} className="animate-spin" /> Iniciando cámara…
                        </div>
                      )}
                    </div>
                    <PrimaryButton disabled={!camReady} onClick={captureFrame} className="mx-auto">
                      <Camera size={14} /> Capturar foto
                    </PrimaryButton>
                  </>
                )}
              </div>
            )}

            {tab === "qr" && (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-surface/60 p-6 text-center">
                {qrError ? (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-[12px] text-rose-300">
                    {qrError}
                  </div>
                ) : qrSession ? (
                  <>
                    <div className="rounded-xl bg-white p-3 shadow-md">
                      <img
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSession.qrSvg)}`}
                        alt="Código QR para enviar factura desde el celular"
                        className="h-48 w-48"
                        data-testid="receipt-qr-img"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="text-[13px] font-medium text-text flex items-center justify-center gap-1.5">
                        <Loader2 size={13} className="animate-spin text-accent" /> Esperando foto desde el celular…
                      </div>
                      <div className="font-mono text-[10.5px] text-faint break-all max-w-md">
                        {qrSession.url}
                      </div>
                      <p className="text-[11px] text-faint">
                        Conecta tu celular a la misma red Wi-Fi, escanea el QR y envía la foto (enlace único, vence en 5 min).
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center gap-2 py-8 text-[12.5px] text-dim">
                    <Loader2 size={16} className="animate-spin" /> Generando enlace temporal…
                  </div>
                )}
                <GhostButton onClick={() => void startQrSession()}>
                  <RefreshCw size={12} /> Regenerar QR
                </GhostButton>
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4">
            <div className="space-y-2">
              <div data-theme="dark" className="relative overflow-hidden rounded-xl border border-line bg-black/50 flex items-center justify-center max-h-72 min-h-[180px]">
                {imagePreview.startsWith("data:application/pdf") ? (
                  <div className="flex flex-col items-center gap-2 p-6 text-center text-dim" data-testid="receipt-pdf-preview">
                    <FileText size={40} className="text-accent" />
                    <span className="max-w-[180px] truncate text-[12px] font-medium text-text">{filename}</span>
                    <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] uppercase text-faint">
                      Documento PDF
                    </span>
                  </div>
                ) : (
                  <img src={imagePreview} alt="Factura capturada" className="max-h-72 w-auto object-contain" />
                )}
                {scanning && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-white">
                    <Loader2 size={22} className="animate-spin" />
                    <span className="text-[11.5px] font-medium">Leyendo factura…</span>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setImagePreview(null);
                    setScanError(null);
                    setConfidence(null);
                    setItems([]);
                    setUseSplits(false);
                    setFxInfo(null);
                    setInlineRate("");
                  }}
                  className="flex items-center gap-1 text-faint hover:text-text"
                >
                  <RefreshCw size={11} /> Cambiar foto
                </button>
                {confidence && (
                  <span className="flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 size={11} /> Confianza: {confidence === "high" ? "alta" : confidence === "low" ? "baja" : "media"}
                  </span>
                )}
              </div>
              <label className="flex items-center gap-1.5 text-[11.5px] text-dim pt-1">
                <input
                  type="checkbox"
                  checked={attachPhoto}
                  onChange={(e) => setAttachPhoto(e.target.checked)}
                />
                Adjuntar foto al movimiento
              </label>
            </div>

            <div className="space-y-3">
              {scanError && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11.5px] text-amber-300">
                  <AlertTriangle size={14} className="mt-0.5 flex-none" />
                  <span>{scanError}</span>
                </div>
              )}

              {fxInfo && !fxInfo.missing && fxInfo.rateApplied && (
                <div
                  data-testid="receipt-fx-converted"
                  className="flex items-start gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-[11.5px] text-sky-300"
                >
                  <CheckCircle2 size={14} className="mt-0.5 flex-none" />
                  <span>
                    Factura en <b>{fxInfo.originalCurrency}</b> ({formatMoney(fxInfo.originalTotalCents, fxInfo.originalCurrency)}) convertida a <b>{meta?.currency || "USD"}</b> (tasa {fxInfo.rateApplied}).
                  </span>
                </div>
              )}

              {fxInfo && fxInfo.missing && (
                <div
                  data-testid="receipt-fx-missing"
                  className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11.5px] text-amber-300"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={14} className="mt-0.5 flex-none" />
                    <span>
                      Factura en <b>{fxInfo.originalCurrency}</b> ({formatMoney(fxInfo.originalTotalCents, fxInfo.originalCurrency)}) — Finanzas está en <b>{meta?.currency || "USD"}</b> y falta la tasa de cambio.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px]">1 {fxInfo.originalCurrency} =</span>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      aria-label={`Tasa de conversión ${fxInfo.originalCurrency}`}
                      className={cn(input, "w-28 py-1 font-mono text-[11.5px]")}
                      placeholder="Ej. 0.00025"
                      value={inlineRate}
                      onChange={(e) => setInlineRate(e.target.value)}
                    />
                    <span className="font-mono text-[11px]">{meta?.currency || "USD"}</span>
                    <GhostButton
                      className="py-0.5 text-[11.5px]"
                      onClick={() => {
                        const rate = Number(inlineRate.trim().replace(",", "."));
                        if (!Number.isFinite(rate) || rate <= 0) {
                          toast("error", "Ingresa una tasa mayor que 0.");
                          return;
                        }
                        setAmount(Math.round(fxInfo.originalTotalCents * rate));
                        setItems(
                          fxInfo.originalItems.map((it) => ({
                            ...it,
                            amount_cents: Math.round(it.amount_cents * rate),
                          })),
                        );
                        setFxInfo({ ...fxInfo, missing: false, rateApplied: rate });
                      }}
                    >
                      Convertir
                    </GhostButton>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-[120px_1fr] gap-2.5">
                <Field label="Tipo">
                  <select className={input} value={type} onChange={(e) => setType(e.target.value as "gasto" | "ingreso")}>
                    <option value="gasto">Gasto</option>
                    <option value="ingreso">Ingreso</option>
                  </select>
                </Field>
                <Field label="Importe">
                  <MoneyInput label="Importe factura" value={amount} onChange={setAmount} className="w-full" />
                </Field>
              </div>

              <Field label="Comercio / Detalle">
                <input
                  className={input}
                  placeholder="p. ej. Supermercado"
                  value={what}
                  onChange={(e) => setWhat(e.target.value)}
                />
              </Field>

              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Fecha">
                  <input type="date" className={input} value={day} onChange={(e) => setDay(e.target.value)} />
                </Field>
                <Field label="Hora">
                  <input type="time" className={input} value={time} onChange={(e) => setTime(e.target.value)} />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Categoría">
                  <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">Sin categoría</option>
                    {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                {accounts.length > 0 && (
                  <Field label="Cuenta">
                    <select className={input} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                      <option value="">Sin cuenta</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </Field>
                )}
              </div>

              <Field label="Etiquetas">
                <input
                  className={input}
                  placeholder="supermercado, semana"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                />
              </Field>

              {items.length > 0 && (
                <div className="rounded-lg border border-line bg-surface/60 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono uppercase tracking-wider text-faint">
                      Ítems detectados ({items.length})
                    </span>
                    {candidateSplits && (
                      <button
                        type="button"
                        onClick={() => setUseSplits((v) => !v)}
                        className={cn(
                          "flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px]",
                          useSplits ? "border-accent bg-accent/15 text-text" : "border-line text-dim hover:bg-hover",
                        )}
                      >
                        <Split size={11} /> {useSplits ? "División activada" : "Dividir por ítems"}
                      </button>
                    )}
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-0.5 text-[11px] text-dim">
                    {items.map((it, i) => (
                      <div key={i} className="flex justify-between gap-2">
                        <span className="truncate">{it.name}</span>
                        <span className="font-mono text-text">{formatMoney(it.amount_cents, meta?.currency)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
