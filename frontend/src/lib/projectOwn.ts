// The types and the fields a project adds to the ones every project has. Pure.

import type { OwnField, OwnType, OwnValue } from "./types";

export const FIELD_KINDS = [["text", "Texto"], ["number", "Número"], ["date", "Fecha"], ["list", "Lista"], ["check", "Sí o no"]] as const;
export const NO_ICON = "●";
export const NO_COLOUR = "#8b8b96";
/** An app nobody has to learn: past this, a project is asking for too much. */
export const MAX_OWN = 30;

const objects = (raw: unknown): Array<Record<string, unknown>> => (Array.isArray(raw) ? raw.filter((x) => Boolean(x) && typeof x === "object") : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** As they are in the file: what cannot be read is left out. */
export const parseTypes = (raw: unknown): OwnType[] =>
  objects(raw).map((t) => ({ name: str(t.name), icon: str(t.icon) || NO_ICON, colour: str(t.colour) || NO_COLOUR })).filter((t) => t.name);

export function parseFields(raw: unknown): OwnField[] {
  return objects(raw).map((f) => ({
    id: str(f.id), name: str(f.name), kind: FIELD_KINDS.find(([k]) => k === f.kind)?.[0] ?? "text",
    options: Array.isArray(f.options) ? f.options.filter((o): o is string => typeof o === "string") : [], card: f.card === true,
  })).filter((f) => f.id && f.name);
}

export function parseValues(raw: unknown): Record<string, OwnValue> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, OwnValue] => ["string", "number", "boolean"].includes(typeof e[1])));
}

/** The value as it is stored; null when it is empty and undefined when it is not one for that field. */
export function readValue(field: OwnField, raw: unknown): OwnValue | null | undefined {
  if (field.kind === "check") return raw === true ? true : null;
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : raw === null || raw === undefined ? "" : undefined;
  if (text === undefined) return undefined;
  if (!text) return null;
  if (field.kind === "number") {
    const n = Number(text.replace(",", "."));
    return Number.isFinite(n) ? n : undefined;
  }
  if (field.kind === "date") return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) ? text : undefined;
  if (field.kind === "list") return field.options.includes(text) ? text : undefined;
  return text.slice(0, 500);
}

/** As a person reads it; empty when the task has none. */
export function valueText(value: OwnValue | undefined): string {
  if (typeof value === "boolean") return value ? "Sí" : "";
  return value === undefined ? "" : typeof value === "number" ? String(value).replace(".", ",") : value;
}
