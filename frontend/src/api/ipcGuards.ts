// Pure validators for the Electron IPC boundary. Everything the renderer sends is untrusted: the
// preload only forwards it, so the main process checks who is asking and the shape of the arguments.

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CaptureChoice = { kind: "image"; dataUrl: string } | { kind: "full" } | { kind: "window"; id: string };

export type BrowserActionName = "back" | "forward" | "reload" | "stop";

const MAX_COORD = 100_000;
const MAX_DATA_URL = 64 * 1024 * 1024;

/** Only the app's own pages (the dev server or a local file) may call the API. */
export function isTrustedSender(url: unknown, devUrl?: string): boolean {
  if (typeof url !== "string" || url === "") return false;
  if (devUrl) {
    try {
      return new URL(url).origin === new URL(devUrl).origin;
    } catch {
      return false;
    }
  }
  return url.startsWith("file://");
}

export function parseBounds(value: unknown): Bounds {
  const v = value as Record<string, unknown> | null;
  const out = {} as Record<string, number>;
  for (const k of ["x", "y", "width", "height"] as const) {
    const n = v && typeof v === "object" ? v[k] : undefined;
    if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > MAX_COORD) throw new Error("Medidas inválidas.");
    out[k] = n;
  }
  return out as unknown as Bounds;
}

export function parseCaptureChoice(value: unknown): CaptureChoice {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== "object") throw new Error("Captura inválida.");
  if (v.kind === "full") return { kind: "full" };
  if (v.kind === "window" && typeof v.id === "string" && v.id.length > 0 && v.id.length < 256) return { kind: "window", id: v.id };
  if (v.kind === "image" && typeof v.dataUrl === "string" && v.dataUrl.length < MAX_DATA_URL) return { kind: "image", dataUrl: v.dataUrl };
  throw new Error("Captura inválida.");
}

export function parseBrowserAction(value: unknown): BrowserActionName {
  if (value === "back" || value === "forward" || value === "reload" || value === "stop") return value;
  throw new Error("Acción de navegador inválida.");
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
