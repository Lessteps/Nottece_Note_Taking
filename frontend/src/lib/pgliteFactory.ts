/**
 * Shared PGlite factory that works in Node/Vitest, dev HTTP, and packaged Electron (`file://`).
 * Packaged Electron loads `index.html` over `file://`, where Chromium's `fetch()` rejects
 * `file:///.../app.asar/dist/assets/*.wasm|.data` URLs; there we read the bytes via IPC and
 * pass precompiled `WebAssembly.Module` instances plus a `Blob` `fsBundle`.
 */

import { api } from "./bridge";

type PGliteInstance = InstanceType<typeof import("@electric-sql/pglite").PGlite>;

interface CompiledPgliteAssets {
  pgliteWasmModule: WebAssembly.Module;
  initdbWasmModule: WebAssembly.Module;
  fsBundle: Blob;
}

let assetsPromise: Promise<CompiledPgliteAssets> | null = null;

function isPackagedElectronFile(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location?.protocol === "file:" &&
    typeof (window as unknown as { nv?: { invoke?: unknown } }).nv?.invoke === "function"
  );
}

function loadElectronPgliteAssets(): Promise<CompiledPgliteAssets> {
  if (!assetsPromise) {
    assetsPromise = api
      .skillGymPgliteAssets()
      .then(async ({ pgliteWasm, initdbWasm, fsBundle }) => {
        const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          return copy.buffer;
        };
        const [pgliteWasmModule, initdbWasmModule] = await Promise.all([
          WebAssembly.compile(toArrayBuffer(pgliteWasm)),
          WebAssembly.compile(toArrayBuffer(initdbWasm)),
        ]);
        return {
          pgliteWasmModule,
          initdbWasmModule,
          fsBundle: new Blob([toArrayBuffer(fsBundle)]),
        };
      })
      .catch((err) => {
        assetsPromise = null;
        throw err;
      });
  }
  return assetsPromise;
}

export async function createPglite(): Promise<PGliteInstance> {
  const mod = await import("@electric-sql/pglite");
  if (isPackagedElectronFile()) {
    const assets = await loadElectronPgliteAssets();
    const db = new mod.PGlite({
      pgliteWasmModule: assets.pgliteWasmModule,
      initdbWasmModule: assets.initdbWasmModule,
      fsBundle: assets.fsBundle,
    });
    await db.waitReady;
    return db;
  }
  const db = new mod.PGlite();
  await db.waitReady;
  return db;
}
