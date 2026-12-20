// Receipt multimodal prompt builder, JSON response parser, and split builder.

import { todayIso } from "./dates.js";
import { sanitizeTags } from "./financeManager.js";

export interface ScannedReceiptItem {
  name: string;
  amount_cents: number;
  category_id?: string;
}

export interface ScannedReceipt {
  merchant: string;
  date: string;
  time: string;
  total_cents: number;
  currency: string;
  type: "gasto" | "ingreso";
  suggested_category_id: string;
  suggested_account_id: string;
  tags: string[];
  items: ScannedReceiptItem[];
  confidence: "high" | "medium" | "low";
  notes: string;
  original_currency?: string;
  original_total_cents?: number;
  fx_rate_applied?: number;
  fx_missing?: boolean;
}

export const RECEIPT_SCAN_SYSTEM_PROMPT = `Eres un extractor estructurado de facturas, tickets y recibos de compra para NoteVault Finanzas.
Debes responder ÚNICAMENTE con un objeto JSON válido (sin markdown ni texto adicional) con esta estructura exacta:
{
  "merchant": "Nombre del comercio o pagador",
  "date": "YYYY-MM-DD",
  "time": "HH:MM",
  "total": 45.90,
  "currency": "USD",
  "type": "gasto",
  "suggested_category_id": "id-de-categoria-o-vacio",
  "suggested_account_id": "id-de-cuenta-o-vacio",
  "tags": ["supermercado"],
  "items": [
    { "name": "Descripción del producto", "amount": 12.50, "category_id": "id-o-vacio" }
  ],
  "confidence": "high",
  "notes": "Resumen breve opcional"
}

REGLAS:
- "total" y cada "items[].amount" son números decimales positivos en la moneda del recibo (ej. 12.50, no centavos).
- Si no ves una fecha o hora legible, devuelve "".
- Si es un comprobante de reembolso, transferencia recibida o nómina, usa "type": "ingreso"; si no, "gasto".
- Usa SOLO ids exactos de las categorías y cuentas provistas por el usuario. Si ninguna aplica, devuelve "".
- "confidence" debe ser "high", "medium" o "low".`;

export function buildReceiptUserPrompt(
  categories: Array<{ id: string; name: string; kind: string }>,
  accounts: Array<{ id: string; name: string; type: string }>,
  currency: string,
  today = todayIso(),
): string {
  const catLines = categories.length
    ? categories.map((c) => `  - ${c.id}: ${c.name} (${c.kind})`).join("\n")
    : "  (sin categorías registradas)";
  const accLines = accounts.length
    ? accounts.map((a) => `  - ${a.id}: ${a.name} (${a.type})`).join("\n")
    : "  (sin cuentas registradas)";

  return (
    `Fecha de referencia hoy: ${today}\n` +
    `Moneda predeterminada: ${currency}\n\n` +
    `Categorías disponibles:\n${catLines}\n\n` +
    `Cuentas disponibles:\n${accLines}\n\n` +
    `Analiza la imagen de la factura o recibo y devuelve solo el JSON.`
  );
}

function stripCodeFences(raw: string): string {
  const trimmed = String(raw || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function toPositiveCents(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.round(Math.abs(value) * 100));
  }
  if (typeof value === "string") {
    const cleaned = value.trim().replace(/[^\d.,-]/g, "");
    if (!cleaned) return 0;
    // Handle decimal comma when no dot is present (e.g. "45,90")
    const normalized =
      cleaned.includes(",") && !cleaned.includes(".")
        ? cleaned.replace(",", ".")
        : cleaned.replace(/,/g, "");
    const n = Number(normalized);
    if (Number.isFinite(n)) return Math.max(0, Math.round(Math.abs(n) * 100));
  }
  return 0;
}

function matchCatalogId(
  rawValue: unknown,
  items: Array<{ id: string; name: string }>,
): string {
  const v = String(rawValue || "").trim();
  if (!v) return "";
  if (items.some((it) => it.id === v)) return v;
  const lower = v.toLowerCase();
  const byName = items.find((it) => it.name.trim().toLowerCase() === lower);
  return byName ? byName.id : "";
}

function normalizeDate(raw: unknown, fallback: string): string {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(y!, m! - 1, d!);
    if (dt.getFullYear() === y && dt.getMonth() === m! - 1 && dt.getDate() === d) {
      return s;
    }
  }
  return fallback;
}

function normalizeTime(raw: unknown): string {
  const s = String(raw || "").trim();
  const m = s.match(/^([01]?\d|2[0-3]):([0-5]\d)/);
  if (!m) return "";
  return `${m[1]!.padStart(2, "0")}:${m[2]!}`;
}

export function parseScannedReceiptResponse(
  raw: string,
  opts: {
    categories?: Array<{ id: string; name: string }>;
    accounts?: Array<{ id: string; name: string }>;
    defaultCurrency?: string;
    fallbackDate?: string;
  } = {},
): ScannedReceipt {
  const jsonText = stripCodeFences(raw);
  let parsed: Record<string, unknown>;
  try {
    const value = JSON.parse(jsonText);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("invalid object");
    }
    parsed = value as Record<string, unknown>;
  } catch {
    throw new Error("La respuesta de IA no contiene un JSON válido de factura.");
  }

  const categories = opts.categories ?? [];
  const accounts = opts.accounts ?? [];
  const fallbackDate = opts.fallbackDate || todayIso();

  const items: ScannedReceiptItem[] = [];
  if (Array.isArray(parsed.items)) {
    for (const rawItem of parsed.items.slice(0, 60)) {
      if (!rawItem || typeof rawItem !== "object") continue;
      const it = rawItem as Record<string, unknown>;
      const name = String(it.name || "").trim().slice(0, 120);
      const amount_cents = toPositiveCents(it.amount ?? it.amount_cents);
      if (!name || amount_cents <= 0) continue;
      const category_id = matchCatalogId(it.category_id, categories);
      items.push({
        name,
        amount_cents,
        ...(category_id ? { category_id } : {}),
      });
    }
  }

  const rawTotalCents = toPositiveCents(parsed.total);
  const itemsSum = items.reduce((acc, it) => acc + it.amount_cents, 0);
  const total_cents = rawTotalCents > 0 ? rawTotalCents : itemsSum;

  const rawConfidence = String(parsed.confidence || "medium").toLowerCase();
  const confidence: ScannedReceipt["confidence"] =
    rawConfidence === "high" || rawConfidence === "low" ? rawConfidence : "medium";

  const type: ScannedReceipt["type"] =
    String(parsed.type || "gasto").toLowerCase() === "ingreso" ? "ingreso" : "gasto";

  const currency =
    String(parsed.currency || opts.defaultCurrency || "USD")
      .trim()
      .toUpperCase()
      .slice(0, 8) || "USD";

  return {
    merchant: String(parsed.merchant || "").trim().slice(0, 160),
    date: normalizeDate(parsed.date, fallbackDate),
    time: normalizeTime(parsed.time),
    total_cents,
    currency,
    type,
    suggested_category_id: matchCatalogId(parsed.suggested_category_id, categories),
    suggested_account_id: matchCatalogId(parsed.suggested_account_id, accounts),
    tags: sanitizeTags(parsed.tags),
    items,
    confidence,
    notes: String(parsed.notes || "").trim().slice(0, 400),
  };
}

/** Groups scanned receipt items into MovementSplit entries matching totalCents when possible. */
export function buildSplitsFromReceiptItems(
  items: ScannedReceiptItem[],
  totalCents: number,
  fallbackCategoryId = "",
): Array<{ category: string; amount_cents: number; note?: string }> | null {
  if (!items.length || totalCents <= 0) return null;
  const byCat = new Map<string, { amount: number; notes: string[] }>();
  let sum = 0;

  for (const it of items) {
    if (it.amount_cents <= 0) continue;
    const cat = it.category_id || fallbackCategoryId;
    const entry = byCat.get(cat) ?? { amount: 0, notes: [] };
    entry.amount += it.amount_cents;
    if (it.name) entry.notes.push(it.name);
    byCat.set(cat, entry);
    sum += it.amount_cents;
  }

  if (byCat.size < 2 || sum !== totalCents) return null;

  return Array.from(byCat.entries()).map(([category, info]) => ({
    category,
    amount_cents: info.amount,
    note: info.notes.slice(0, 3).join(", ").slice(0, 120),
  }));
}
