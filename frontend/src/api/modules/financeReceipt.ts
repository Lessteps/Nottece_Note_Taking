// IPC endpoints for Finanzas receipt scanning (multimodal vision extraction +
// ephemeral local LAN QR phone capture).

import {
  AIConfig,
  IMAGE_UNSUPPORTED_MSG,
  sendMultimodalChat,
  supportsImageInput,
  type MultimodalChatMessage,
} from "../../core/aiClient.js";
import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import {
  buildReceiptUserPrompt,
  parseScannedReceiptResponse,
  RECEIPT_SCAN_SYSTEM_PROMPT,
  type ScannedReceipt,
} from "../../core/financeReceipt.js";
import { getReceiptCaptureServer } from "../../core/financeReceiptCapture.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";

const DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const MAX_DATA_URL_LEN = 14 * 1024 * 1024; // ~10 MB binary image in base64

export function financeReceiptApi(app: AppState) {
  const aiCfg = (): AIConfig => AIConfig.fromDict(AppConfig.get_ai_config());

  return {
    async fin_receipt_scan(dataUrl: unknown): Promise<ScannedReceipt> {
      const img = String(dataUrl || "").trim();
      if (!img || img.length > MAX_DATA_URL_LEN || !DATA_URL_RE.test(img)) {
        throw new ApiError("Imagen inválida o demasiado grande (usa PNG, JPEG o WebP hasta 10 MB).");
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
            { type: "image_url", image_url: { url: img } },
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
        return parseScannedReceiptResponse(raw, {
          categories,
          accounts,
          defaultCurrency: currency,
          fallbackDate: today,
        });
      } catch (err) {
        throw new ApiError((err as Error).message || "No se pudo interpretar la factura.");
      }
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
