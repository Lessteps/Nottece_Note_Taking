// Receipts gallery view (Facturas): browse, filter, preview images/PDFs, jump to edit, and delete.

import { Camera, ExternalLink, FileText, Pencil, Receipt, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import type { FinReceiptEntry } from "../../lib/types";
import { useApp } from "../../store/app";
import { accountOf, categoryOf, useFinance } from "../../store/finance";
import { GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { EmptyState, IconChip } from "../common/kit";
import { cn, confirmAction } from "../ui";
import { TYPE_COLOURS } from "./parts";

function ReceiptCard({
  entry,
  onOpenImage,
  onOpenPdf,
  onEditMovement,
  onDelete,
}: {
  entry: FinReceiptEntry;
  onOpenImage: (url: string, title: string) => void;
  onOpenPdf: () => void;
  onEditMovement: () => void;
  onDelete: () => void;
}) {
  const meta = useFinance((s) => s.meta);
  const [thumb, setThumb] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (entry.kind !== "image") return;
    let live = true;
    api.attachRead(entry.ref)
      .then((res) => {
        if (live) setThumb(res.data_url);
      })
      .catch(() => {
        if (live) setMissing(true);
      });
    return () => {
      live = false;
    };
  }, [entry.kind, entry.ref]);

  const cat = categoryOf(meta, entry.category);
  const acc = accountOf(meta, entry.account_id);

  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-sm transition hover:border-line-strong" data-testid="receipt-card">
      <button
        type="button"
        onClick={() => {
          if (entry.kind === "pdf") onOpenPdf();
          else if (thumb) onOpenImage(thumb, entry.what || entry.filename);
        }}
        className="relative grid h-28 w-full place-items-center overflow-hidden border-b border-line bg-surface/70 hover:opacity-95"
      >
        {entry.kind === "pdf" ? (
          <div className="flex flex-col items-center gap-1.5 px-3 text-center">
            <FileText size={34} className="text-accent" />
            <span className="max-w-full truncate text-[11.5px] font-medium text-text">{entry.filename}</span>
            <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] uppercase text-faint">
              PDF
            </span>
          </div>
        ) : missing ? (
          <span className="text-[12px] text-faint">Archivo no disponible</span>
        ) : !thumb ? (
          <span className="text-[12px] text-faint">Cargando…</span>
        ) : (
          <img src={thumb} alt={entry.what || entry.filename} className="h-full w-full object-cover" />
        )}
      </button>

      <div className="flex flex-1 flex-col gap-1.5 p-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-text">
              {entry.what || entry.filename}
            </div>
            <div className="font-mono text-[11px] text-faint">{entry.date} · {entry.kind === "pdf" ? "PDF" : "Imagen"}</div>
          </div>
          <span
            className="flex-none font-mono text-[13px] font-semibold"
            style={{ color: TYPE_COLOURS[entry.type] }}
          >
            {formatMoney(entry.amount_cents, entry.currency)}
          </span>
        </div>

        <div className="flex flex-wrap gap-1 text-[10.5px] text-dim">
          {cat && (
            <span className="rounded bg-elevated px-1.5 py-0.5">
              {cat.icon} {cat.name}
            </span>
          )}
          {acc && (
            <span className="rounded bg-elevated px-1.5 py-0.5">
              {acc.icon ? `${acc.icon} ` : ""}{acc.name}
            </span>
          )}
          {entry.tags.slice(0, 2).map((tag) => (
            <span key={tag} className="rounded-full border border-line px-1.5 py-0.5 font-mono text-faint">
              #{tag}
            </span>
          ))}
        </div>

        <div className="mt-auto flex items-center gap-1 border-t border-line/60 pt-1.5">
          <GhostButton
            onClick={() => {
              if (entry.kind === "pdf") onOpenPdf();
              else if (thumb) onOpenImage(thumb, entry.what || entry.filename);
            }}
          >
            <ExternalLink size={11} /> Ver
          </GhostButton>
          <GhostButton onClick={onEditMovement}>
            <Pencil size={11} /> Editar
          </GhostButton>
          <span className="flex-1" />
          <GhostButton danger title="Borrar factura" onClick={onDelete}>
            <Trash2 size={11} />
          </GhostButton>
        </div>
      </div>
    </div>
  );
}

export function Receipts() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const edit = useFinance((s) => s.edit);
  const changed = useFinance((s) => s.changed);
  const setReceiptScannerOpen = useFinance((s) => s.setReceiptScannerOpen);
  const toast = useApp((s) => s.toast);

  const [entries, setEntries] = useState<FinReceiptEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "image" | "pdf">("all");
  const [catFilter, setCatFilter] = useState("");
  const [accFilter, setAccFilter] = useState("");
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);

  const reload = () => {
    setLoading(true);
    api.finReceipts()
      .then((list) => setEntries(list))
      .catch((e) => toast("error", (e as Error).message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (kindFilter !== "all" && e.kind !== kindFilter) return false;
      if (catFilter && e.category !== catFilter) return false;
      if (accFilter && e.account_id !== accFilter) return false;
      if (q) {
        const text = `${e.what} ${e.filename} ${e.tags.join(" ")} ${e.date}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [entries, query, kindFilter, catFilter, accFilter]);

  const cats = meta?.categories ?? [];
  const accounts = meta?.accounts ?? [];
  const baseCur = meta?.currency;
  const spendTotal = filtered
    .filter((e) => e.type === "gasto" && (!baseCur || e.currency === baseCur))
    .reduce((a, e) => a + e.amount_cents, 0);
  const pdfCount = filtered.filter((e) => e.kind === "pdf").length;
  const imgCount = filtered.length - pdfCount;
  const uncategorised = filtered.filter((e) => !e.category).length;
  const biggest = filtered.reduce<FinReceiptEntry | null>((m, e) => (!m || e.amount_cents > m.amount_cents ? e : m), null);
  const sel = cn(inputBase, "py-1 text-[12px]");

  const handleEditMovement = async (entry: FinReceiptEntry) => {
    try {
      const dayMovs = await api.finRange(entry.date, entry.date);
      const found = dayMovs.find((m) => m.id === entry.movement_id);
      if (!found) {
        toast("error", "Ese movimiento ya no existe.");
        return;
      }
      edit({ day: entry.date, kind: found.type, movement: found });
    } catch (err) {
      toast("error", (err as Error).message);
    }
  };

  const handleDelete = async (entry: FinReceiptEntry) => {
    const ok = await confirmAction(
      "Borrar factura",
      `Se moverá «${entry.filename}» a la papelera del vault. El movimiento se conserva.`,
      "Borrar",
      true,
    );
    if (!ok) return;
    try {
      await api.finReceiptDelete(entry.date, entry.movement_id, entry.ref);
      toast("info", "Factura movida a la papelera.");
      reload();
      await changed();
    } catch (err) {
      toast("error", (err as Error).message);
    }
  };

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconChip colour="var(--nv-accent)"><Receipt size={16} /></IconChip>
        <div>
          <h1 className="text-[21px] font-semibold leading-tight text-text">Facturas</h1>
          <span className="text-[12.5px] text-faint">
            {filtered.length} {filtered.length === 1 ? "archivo" : "archivos"}
          </span>
        </div>
        <span className="flex-1" />
        <PrimaryButton onClick={() => setReceiptScannerOpen(true)}>
          <Camera size={14} /> Escanear factura
        </PrimaryButton>
      </div>

      {filtered.length > 0 && (
        <div data-receipts-summary className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-sm lg:grid-cols-4">
          {[
            { label: "Gasto facturado", value: formatMoney(spendTotal, baseCur), sub: "en moneda base", colour: TYPE_COLOURS.gasto },
            { label: "Mayor factura", value: biggest ? formatMoney(biggest.amount_cents, biggest.currency) : "—", sub: biggest ? biggest.what || biggest.filename : "", colour: undefined },
            { label: "Archivos", value: `${imgCount} img · ${pdfCount} PDF`, sub: "tipos adjuntos", colour: undefined },
            { label: "Sin categoría", value: String(uncategorised), sub: uncategorised ? "conviene clasificarlas" : "todo clasificado", colour: uncategorised ? "var(--nv-warn)" : "var(--nv-mint)" },
          ].map((t) => (
            <div key={t.label} className="bg-card px-4 py-2.5">
              <div className="text-[10.5px] font-medium uppercase tracking-wide text-faint">{t.label}</div>
              <div className="truncate font-mono text-[17px] font-semibold text-text" style={t.colour ? { color: t.colour } : undefined}>{t.value}</div>
              <div className="truncate text-[11px] text-faint">{t.sub}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          className={cn(sel, "w-60")}
          placeholder="🔎 Buscar comercio, archivo o #etiqueta…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Filtrar por tipo de archivo"
          className={sel}
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as "all" | "image" | "pdf")}
        >
          <option value="all">Todos</option>
          <option value="image">Imágenes</option>
          <option value="pdf">PDF</option>
        </select>
        {cats.length > 0 && (
          <select aria-label="Filtrar por categoría" className={sel} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="">Categoría: todas</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
        )}
        {accounts.length > 0 && (
          <select aria-label="Filtrar por cuenta" className={sel} value={accFilter} onChange={(e) => setAccFilter(e.target.value)}>
            <option value="">Cuenta: todas</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.icon ? `${a.icon} ` : ""}{a.name}</option>)}
          </select>
        )}
      </div>

      {loading ? (
        <div className="p-8 text-center text-[13px] text-faint">Cargando facturas…</div>
      ) : !filtered.length ? (
        <EmptyState
          icon={<Receipt size={22} />}
          title={entries.length ? "No hay facturas que coincidan con el filtro." : "Todavía no tenés facturas adjuntas."}
          hint={entries.length ? "Probá quitando algún filtro." : "Escaneá una factura y queda ligada a su movimiento."}
          action={!entries.length ? (
            <PrimaryButton onClick={() => setReceiptScannerOpen(true)}>
              <Camera size={14} /> Escanear primera factura
            </PrimaryButton>
          ) : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {filtered.map((entry) => (
            <ReceiptCard
              key={`${entry.movement_id}:${entry.ref}`}
              entry={entry}
              onOpenImage={(url, title) => setLightbox({ url, title })}
              onOpenPdf={() => {
                api.attachOpen(entry.ref).catch((err) => toast("error", (err as Error).message));
              }}
              onEditMovement={() => void handleEditMovement(entry)}
              onDelete={() => void handleDelete(entry)}
            />
          ))}
        </div>
      )}

      {lightbox && (
        <div
          role="dialog"
          aria-label={lightbox.title}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-6"
          onMouseDown={() => setLightbox(null)}
        >
          <div className="mb-3 flex w-full max-w-4xl items-center justify-between text-white">
            <span className="truncate text-[13px] font-medium">{lightbox.title}</span>
            <button
              type="button"
              aria-label="Cerrar vista previa"
              onClick={() => setLightbox(null)}
              className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20"
            >
              <X size={16} />
            </button>
          </div>
          <img
            src={lightbox.url}
            alt={lightbox.title}
            className="max-h-[82vh] max-w-full rounded-xl shadow-2xl"
            onMouseDown={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
