import { afterEach, expect, it, vi } from "vitest";
import { DOWNLOAD_CANCELLED } from "../lib/moduleCatalog.js";
import { downloadOfficialPackage } from "./officialModuleDownload.js";

afterEach(() => { vi.unstubAllGlobals(); });

const chunks = (...sizes: number[]) => new Response(new ReadableStream({
  start(c) {
    for (const n of sizes) c.enqueue(new Uint8Array(n).fill(7));
    c.close();
  },
}));

it("reports the bytes received while it downloads", async () => {
  vi.stubGlobal("fetch", async () => chunks(3, 5, 2));
  const seen: number[] = [];
  const bytes = await downloadOfficialPackage("https://x", 10, { onProgress: (n) => seen.push(n) });
  expect(seen).toEqual([3, 8, 10]);
  expect(bytes.equals(Buffer.alloc(10, 7))).toBe(true);
});

it("a cancelled download says so, instead of blaming the connection", async () => {
  vi.stubGlobal("fetch", (_url: string, { signal }: RequestInit) => new Promise((_ok, fail) => {
    signal!.addEventListener("abort", () => fail(signal!.reason as Error));
  }));
  const cancel = new AbortController();
  const download = downloadOfficialPackage("https://x", 10, { cancel: cancel.signal });
  cancel.abort();
  await expect(download).rejects.toThrow(DOWNLOAD_CANCELLED);
});

it("keeps the messages for a missing package, a failed connection and a wrong size", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  await expect(downloadOfficialPackage("https://x", 10)).rejects.toThrow("aún no está disponible en el catálogo");
  vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
  await expect(downloadOfficialPackage("https://x", 10)).rejects.toThrow("No se pudo descargar el módulo oficial");
  vi.stubGlobal("fetch", async () => chunks(11));
  await expect(downloadOfficialPackage("https://x", 10)).rejects.toThrow("integridad");
  vi.stubGlobal("fetch", async () => chunks(9));
  await expect(downloadOfficialPackage("https://x", 10)).rejects.toThrow("integridad");
});
