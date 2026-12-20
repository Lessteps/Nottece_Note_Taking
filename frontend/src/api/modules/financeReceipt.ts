// IPC endpoints for Finanzas receipt scanning (multimodal vision extraction +
// ephemeral local LAN QR phone capture).

import * as path from "node:path";
import {
  AIConfig,
  IMAGE_UNSUPPORTED_MSG,
  sendChat,
  sendMultimodalChat,
  supportsImageInput,
  type ChatMessage,
  type MultimodalChatMessage,
} from "../../core/aiClient.js";
import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { detectPdfMagic, extractPdfText } from "../../core/financePdf.js";
import {
  buildReceiptUserPrompt,
  parseScannedReceiptResponse,
  RECEIPT_SCAN_SYSTEM_PROMPT,
  type ScannedReceipt,
} from "../../core/financeReceipt.js";
import { sanitizeTags } from "../../core/financeManager.js";
import { matchAutoRule } from "../../core/financeRules.js";
import { getReceiptCaptureServer } from "../../core/financeReceiptCapture.js";
import { removeModuleAttachment } from "../../core/moduleAttachments.js";
import type { FinReceiptEntry, FinRule, MovementType } from "../../lib/types.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { optDate } from "../common.js";
import { checkRef } from "./files.js";

const IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const PDF_DATA_URL_RE = /^data:application\/pdf;base64,([A-Za-z0-9+/=\s]+)$/i;
const MAX_IMAGE_DATA_URL_LEN = 14 * 1024 * 1024; // ~10 MB binary image
const MAX_PDF_DATA_URL_LEN = 21 * 1024 * 1024; // ~15 MB binary PDF

export function financeReceiptApi(app: AppState) {
  const aiCfg = (): AIConfig => AIConfig.fromDict(AppConfig.get_ai_config());

  const applyAutoRulesToReceipt = (
    fm: { rules: () => Record<string, any>[] },
    parsed: ScannedReceipt,
    categories: Array<{ id: string; name: string; kind: string }>,
    accounts: Array<{ id: string; name: string; type: string }>,
  ): ScannedReceipt => {
    const rule = matchAutoRule(fm.rules() as FinRule[], parsed.merchant, parsed.type);
    if (!rule) return parsed;
    const validCat = categories.find((c) => c.id === rule.category && c.kind === parsed.type);
    const validAcc = rule.account_id ? accounts.find((a) => a.id === rule.account_id) : undefined;
    return {
      ...parsed,
      ...(validCat ? { suggested_category_id: validCat.id } : {}),
      ...(!parsed.suggested_account_id && validAcc ? { suggested_account_id: validAcc.id } : {}),
      ...(rule.tags && rule.tags.length > 0
        ? { tags: sanitizeTags([...parsed.tags, ...rule.tags]) }
        : {}),
    };
  };

  const applyFxConversionToReceipt = (
    fm: {
      currency: () => string;
      convertToBase: (
        amountCents: number,
        fromCurrency: string,
      ) => { converted_cents: number; rate: number; missing_rate: boolean };
    },
    parsed: ScannedReceipt,
  ): ScannedReceipt => {
    const baseCurr = String(fm.currency() || "USD").toUpperCase().trim() || "USD";
    const srcCurr = String(parsed.currency || "").toUpperCase().trim();
    if (!srcCurr || srcCurr === baseCurr) return parsed;

    const conv = fm.convertToBase(parsed.total_cents, srcCurr);
    if (conv.missing_rate) {
      return {
        ...parsed,
        currency: srcCurr,
        original_currency: srcCurr,
        original_total_cents: parsed.total_cents,
        fx_missing: true,
      };
    }

    return {
      ...parsed,
      currency: baseCurr,
      total_cents: conv.converted_cents,
      items: parsed.items.map((it) => ({
        ...it,
        amount_cents: Math.round(it.amount_cents * conv.rate),
      })),
      original_currency: srcCurr,
      original_total_cents: parsed.total_cents,
      fx_rate_applied: conv.rate,
      fx_missing: false,
    };
  };

  return {
    async fin_receipt_scan(dataUrl: unknown): Promise<ScannedReceipt> {
      const payload = String(dataUrl || "").trim();
      const pdfMatch = payload.match(PDF_DATA_URL_RE);
      const isPdf = Boolean(pdfMatch);

      if (isPdf) {
        if (payload.length > MAX_PDF_DATA_URL_LEN) {
          throw new ApiError("El PDF es demasiado grande (máximo 15 MB).");
        }
        const pdfBuf = Buffer.from(pdfMatch![1]!.replace(/\s+/g, ""), "base64");
        if (!detectPdfMagic(pdfBuf)) {
          throw new ApiError("El archivo no es un PDF válido.");
        }
        const cfg = aiCfg();
        if (cfg.is_bridge) {
          throw new ApiError("La lectura automática de PDF requiere un proveedor de IA conectado por API, no en modo Puente.");
        }
        const extracted = extractPdfText(pdfBuf);
        if (extracted.replace(/\s+/g, "").length < 20) {
          throw new ApiError(
            "Este PDF parece ser una imagen escaneada sin texto seleccionable. Podés completar los datos manualmente y adjuntar el PDF, o subir una captura.",
          );
        }

        const fm = app.mgrs().finances;
        const categories = fm.categories(null, false).map((c) => ({
          id: String(c.id),
          name: String(c.name),
          kind: String(c.kind),
        }));
        const accounts = fm.accounts(false).map((a) => ({
          id: String(a.id),
          name: String(a.name),
          type: String(a.type),
        }));
        const currency = fm.currency() || "USD";
        const today = todayIso();

        const messages: ChatMessage[] = [
          { role: "system", content: RECEIPT_SCAN_SYSTEM_PROMPT },
          {
            role: "user",
            content:
              `${buildReceiptUserPrompt(categories, accounts, currency, today)}\n\n` +
              `TEXTO EXTRAÍDO DEL PDF:\n${extracted}`,
          },
        ];

        let raw: string;
        try {
          raw = await sendChat(
            new AIConfig({
              provider: cfg.provider,
              base_url: cfg.base_url,
              model: cfg.model,
              api_key: cfg.api_key,
              temperature: 0.1,
              max_tokens: 1500,
              include_note: false,
              claude_path: cfg.claude_path,
            }),
            messages,
          );
        } catch (err) {
          throw new ApiError((err as Error).message || "Error al analizar el PDF con IA.");
        }

        try {
          const parsed = parseScannedReceiptResponse(raw, {
            categories,
            accounts,
            defaultCurrency: currency,
            fallbackDate: today,
          });
          return applyFxConversionToReceipt(
            fm,
            applyAutoRulesToReceipt(fm, parsed, categories, accounts),
          );
        } catch (err) {
          throw new ApiError((err as Error).message || "No se pudo interpretar el PDF.");
        }
      }

      if (!payload || payload.length > MAX_IMAGE_DATA_URL_LEN || !IMAGE_DATA_URL_RE.test(payload)) {
        throw new ApiError("Archivo inválido o demasiado grande (usa PNG, JPEG, WebP o PDF).");
      }

      const cfg = aiCfg();
      if (!supportsImageInput(cfg)) {
        throw new ApiError(
          cfg.is_bridge
            ? "El escáner visual requiere un proveedor conectado con visión (OpenAI, Gemini, etc.), no en modo Puente."
            : IMAGE_UNSUPPORTED_MSG,
        );
      }

      const fm = app.mgrs().finances;
      const categories = fm.categories(null, false).map((c) => ({
        id: String(c.id),
        name: String(c.name),
        kind: String(c.kind),
      }));
      const accounts = fm.accounts(false).map((a) => ({
        id: String(a.id),
        name: String(a.name),
        type: String(a.type),
      }));
      const currency = fm.currency() || "USD";
      const today = todayIso();

      const messages: MultimodalChatMessage[] = [
        { role: "system", content: RECEIPT_SCAN_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: buildReceiptUserPrompt(categories, accounts, currency, today) },
            { type: "image_url", image_url: { url: payload } },
          ],
        },
      ];

      let raw: string;
      try {
        raw = await sendMultimodalChat(
          new AIConfig({
            provider: cfg.provider,
            base_url: cfg.base_url,
            model: cfg.model,
            api_key: cfg.api_key,
            temperature: 0.1,
            max_tokens: 1500,
            include_note: false,
            claude_path: cfg.claude_path,
          }),
          messages,
        );
      } catch (err) {
        throw new ApiError((err as Error).message || "Error al analizar la factura con IA.");
      }

      try {
        const parsed = parseScannedReceiptResponse(raw, {
          categories,
          accounts,
          defaultCurrency: currency,
          fallbackDate: today,
        });
        return applyFxConversionToReceipt(
          fm,
          applyAutoRulesToReceipt(fm, parsed, categories, accounts),
        );
      } catch (err) {
        throw new ApiError((err as Error).message || "No se pudo interpretar la factura.");
      }
    },

    fin_receipts(): FinReceiptEntry[] {
      const fm = app.mgrs().finances;
      const entries: Array<FinReceiptEntry & { _created: string }> = [];
      for (const d of fm.allDays()) {
        const dStr = todayIso(d);
        for (const m of fm.day(d)) {
          const atts = Array.isArray(m.attachments) ? m.attachments : [];
          for (const rawRef of atts) {
            const ref = String(rawRef || "");
            if (!ref) continue;
            const filename = path.posix.basename(ref.replace(/\\/g, "/"));
            entries.push({
              ref,
              filename,
              kind: filename.toLowerCase().endsWith(".pdf") ? "pdf" : "image",
              movement_id: String(m.id || ""),
              date: dStr,
              type: String(m.type || "gasto") as MovementType,
              amount_cents: Number(m.amount_cents) || 0,
              currency: String(m.currency || fm.currency() || "USD"),
              what: String(m.what || ""),
              category: String(m.category || ""),
              account_id: String(m.account_id || ""),
              tags: Array.isArray(m.tags) ? m.tags.map(String) : [],
              _created: String(m.created || ""),
            });
          }
        }
      }
      entries.sort((a, b) => {
        const dc = b.date.localeCompare(a.date);
        if (dc !== 0) return dc;
        return b._created.localeCompare(a._created);
      });
      return entries.map(({ _created: _, ...rest }) => rest);
    },

    fin_receipt_delete(day: string, mid: string, ref: string): { ok: boolean } {
      const d = optDate(day);
      if (!d) throw new ApiError("Fecha inválida.");
      const verifiedRef = checkRef(ref);
      const fm = app.mgrs().finances;
      const mov = fm.get(d, String(mid));
      if (!mov) throw new ApiError("Ese movimiento ya no existe.");
      const atts: string[] = Array.isArray(mov.attachments) ? mov.attachments.map(String) : [];
      if (!atts.includes(verifiedRef)) {
        throw new ApiError("Ese adjunto no pertenece a este movimiento.");
      }
      fm.update(d, String(mid), { attachments: atts.filter((r) => r !== verifiedRef) });
      removeModuleAttachment(app.root, verifiedRef, "finanzas-adjuntos");
      return { ok: true };
    },

    async fin_receipt_capture_start() {
      return getReceiptCaptureServer().start();
    },

    fin_receipt_capture_poll(sessionId: unknown) {
      return getReceiptCaptureServer().poll(String(sessionId || ""));
    },

    fin_receipt_capture_stop(sessionId?: unknown) {
      getReceiptCaptureServer().stop(sessionId ? String(sessionId) : undefined);
      return { ok: true };
    },

    _shutdown_finance_receipt_capture(): void {
      getReceiptCaptureServer().stop();
    },
  };
}
