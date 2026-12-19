import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../core/errors.js";
import { AppState } from "../appState.js";

const mockSupportsImageInput = vi.fn((_cfg: unknown) => true);
const mockSendMultimodalChat = vi.fn();

vi.mock("../../core/aiClient.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/aiClient.js")>();
  return {
    ...actual,
    supportsImageInput: (...args: Parameters<typeof actual.supportsImageInput>) =>
      mockSupportsImageInput(...args),
    sendMultimodalChat: (...args: Parameters<typeof actual.sendMultimodalChat>) =>
      mockSendMultimodalChat(...args),
  };
});

import { financeApi } from "./finance.js";
import { financeReceiptApi } from "./financeReceipt.js";

const TINY_PNG_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

describe("financeReceiptApi", () => {
  let tmpDir: string;
  let app: AppState;
  let finApi: ReturnType<typeof financeApi>;
  let api: ReturnType<typeof financeReceiptApi>;

  beforeEach(() => {
    vi.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_rcpt_"));
    app = new AppState(tmpDir);
    finApi = financeApi(app);
    api = financeReceiptApi(app);
  });

  afterEach(() => {
    api.fin_receipt_capture_stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("rejects invalid data URLs and reports unsupported vision providers cleanly", async () => {
    await expect(api.fin_receipt_scan("not-a-data-url")).rejects.toThrow(ApiError);
    await expect(api.fin_receipt_scan("data:image/svg+xml;base64,PHN2Zz4=")).rejects.toThrow(ApiError);

    mockSupportsImageInput.mockReturnValue(false);
    await expect(api.fin_receipt_scan(TINY_PNG_URL)).rejects.toThrow(ApiError);
  });

  it("scans a receipt via multimodal AI and matches vault categories/accounts", async () => {
    const food = finApi.fin_category_save("", { name: "Comida", kind: "gasto", icon: "🍔", colour: "#f97316" })!;
    const card = finApi.fin_account_save("", { name: "Visa", type: "tarjeta_credito", colour: "#38bdf8" })!;

    mockSupportsImageInput.mockReturnValue(true);
    mockSendMultimodalChat.mockResolvedValue(
      JSON.stringify({
        merchant: "Mercado Feliz",
        date: "2026-12-19",
        time: "11:25",
        total: 32.4,
        currency: "USD",
        type: "gasto",
        suggested_category_id: food.id,
        suggested_account_id: card.id,
        tags: ["mercado"],
        items: [{ name: "Pan y leche", amount: 32.4, category_id: food.id }],
        confidence: "high",
      }),
    );

    const res = await api.fin_receipt_scan(TINY_PNG_URL);
    expect(res.merchant).toBe("Mercado Feliz");
    expect(res.total_cents).toBe(3240);
    expect(res.suggested_category_id).toBe(food.id);
    expect(res.suggested_account_id).toBe(card.id);
    expect(res.tags).toEqual(["mercado"]);
  });

  it("starts, polls, and stops the LAN capture server over IPC methods", async () => {
    const session = await api.fin_receipt_capture_start();
    expect(session.url).toContain("/c/");
    expect(session.qrSvg).toContain("<svg");
    expect(api.fin_receipt_capture_poll(session.sessionId).status).toBe("waiting");
    expect(api.fin_receipt_capture_stop(session.sessionId)).toEqual({ ok: true });
    expect(api.fin_receipt_capture_poll(session.sessionId).status).toBe("expired");
  });
});
