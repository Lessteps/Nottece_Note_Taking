import { BrowserWindow, dialog, protocol, net } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { APP_DATA_DIR } from "../src/api/appConfig";
import { moduleAssets as served } from "../src/api/moduleAssets";
import { declinedModules } from "../src/api/moduleSuggestions";
import { downloadOfficialPackage } from "../src/api/officialModuleDownload";
import { MAX_PACKAGE_CONTENT, ModulePackageIntegrityError, OptionalModulePackages } from "../src/api/optionalModulePackages";
import { ApiError } from "../src/core/errors";
import { isFileInside } from "../src/core/urlPolicy.js";
import type { OfficialModuleId } from "../src/lib/moduleCatalog";
import { appIndexFileUrl } from "./windowFactory";

/** The biggest package is about 30 MB: a slow connection needs several minutes. */
const DOWNLOAD_TIMEOUT = 15 * 60_000;
const MIME = { ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".wasm": "application/wasm", ".data": "application/octet-stream" } as const;
interface Catalog { id: string; assetName: string; releaseTag: string; byteLength: number; sha256: string }
type Status = "missing" | "active" | "outdated" | "damaged";
let protocolInstalled = false;

function installAssetProtocol() {
  if (protocolInstalled) return;
  const base = path.dirname(fileURLToPath(appIndexFileUrl()));
  protocol.handle("file", (request) => {
    const url = new URL(request.url);
    // file: serves the app itself, never the rest of the disk: a page that ran injected
    // script could otherwise read ~/.ssh or the settings file through it.
    if (url.host || !isFileInside(fileURLToPath(url), [base])) {
      return new Response("", { status: 403 });
    }
    if (!url.search && request.method === "GET") {
      const key = path.relative(base, fileURLToPath(url)).split(path.sep).join("/");
      const bytes = served.get(key);
      if (bytes) {
        const mime = MIME[path.extname(key) as keyof typeof MIME];
        return new Response(new Uint8Array(bytes), { headers: { "Content-Type": mime, "Cache-Control": "no-store" } });
      }
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });
  protocolInstalled = true;
}

export function createModuleDelivery<Provider extends object>({ id, title, manifestName, exportName, activate, valid, acceptsAsset }: {
  id: OfficialModuleId;
  title: string;
  manifestName: string;
  exportName: string;
  /** With null, it resolves when the module has stopped writing. */
  activate: (provider: Provider | null) => void | Promise<void>;
  valid: (provider: unknown) => provider is Provider;
  acceptsAsset: (key: string) => boolean;
}) {
  let catalog: Catalog | undefined;
  let packages: OptionalModulePackages;
  /** Where the installer carries the package, for the modules that come with the app. */
  let includedFile = "";
  let status: Status = "missing";
  let active: Provider | null = null;
  let contents = new Map<string, Buffer>();
  let changing = false;
  let downloading: Promise<ReturnType<typeof getStatus>> | null = null;
  let cancelDownload = new AbortController();
  let progress: number | null = null;
  /** The user cancelled a download: the automatic update waits until they ask for one, or the app opens again. */
  let paused = false;

  function broadcast(channel: string, value: boolean | number | null) {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, id, value);
    }
  }
  const notify = (active: boolean) => broadcast("nv-module-availability", active);

  /** Downloads the package telling every window how far it is, once per percent; null when it ends, well or not. */
  async function fetchPackage({ releaseTag, assetName, byteLength }: Catalog): Promise<Buffer> {
    const report = (percent: number | null) => broadcast("nv-module-progress", progress = percent);
    report(0);
    try {
      return await downloadOfficialPackage(`https://github.com/Lessteps/Nottece_Note_Taking/releases/download/${releaseTag}/${assetName}`, byteLength, {
        timeout: DOWNLOAD_TIMEOUT,
        cancel: cancelDownload.signal,
        onProgress: (received) => {
          const percent = Math.floor((received / byteLength) * 100);
          if (percent !== progress) report(percent);
        },
      });
    } finally {
      report(null);
    }
  }

  const readIncluded = (): Buffer | null => (fs.existsSync(includedFile) ? fs.readFileSync(includedFile) : null);

  async function prepare(bytes: Buffer) {
    if (bytes.length !== catalog!.byteLength) throw new ModulePackageIntegrityError();
    packages.validate(id, bytes);
    const parsed = JSON.parse(gunzipSync(bytes, { maxOutputLength: MAX_PACKAGE_CONTENT }).toString("utf8"));
    if (parsed?.format !== 1 || typeof parsed.backend !== "string" || !parsed.files || typeof parsed.files !== "object") {
      throw new ModulePackageIntegrityError();
    }
    const files = new Map<string, Buffer>();
    for (const [key, value] of Object.entries(parsed.files)) {
      if (!acceptsAsset(key) || typeof value !== "string" || !value.length) throw new ModulePackageIntegrityError();
      files.set(key, Buffer.from(value, "base64"));
    }
    // Import the exact verified bytes, never a path supplied by the renderer or
    // a mutable extracted JavaScript file. Only the installer-pinned hash is trusted.
    const url = `data:text/javascript;base64,${Buffer.from(parsed.backend).toString("base64")}`;
    const provider: unknown = (await import(/* @vite-ignore */ url))[exportName];
    if (!valid(provider)) throw new ModulePackageIntegrityError();
    for (const key of files.keys()) {
      if (served.has(key) && !contents.has(key)) throw new ModulePackageIntegrityError();
    }
    return { provider, files };
  }

  async function init(): Promise<void> {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const manifest = path.join(here, manifestName);
    if (!fs.existsSync(manifest)) return; // regular developer build
    const data = JSON.parse(fs.readFileSync(manifest, "utf8")) as Catalog;
    if (data.id !== id || !/^[a-f0-9]{64}$/.test(data.sha256) ||
        data.assetName !== `${id}-${data.sha256.slice(0, 16)}.nvmodule` ||
        !/^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(data.releaseTag) ||
        !Number.isSafeInteger(data.byteLength) || data.byteLength < 1 || data.byteLength > 64 * 1024 * 1024) {
      throw new Error(`El instalador contiene un catálogo de ${title} inválido.`);
    }
    catalog = data;
    includedFile = path.join(here, "included", data.assetName);
    packages = new OptionalModulePackages(path.join(APP_DATA_DIR, "module-packages"), [data]);
    installAssetProtocol();
    try {
      const included = readIncluded();
      const bytes = included ? packages.readIncluded(id, included, declinedModules().includes(id)) : packages.read(id);
      if (bytes) {
        const prepared = await prepare(bytes);
        await activate(active = prepared.provider);
        contents = prepared.files;
        for (const [key, bytes] of contents) served.set(key, bytes);
        status = "active";
      }
    } catch (error) {
      if (error instanceof ModulePackageIntegrityError && packages.hasOtherVersion(id)) {
        status = "outdated"; // installed by another version of the app
        return;
      }
      console.warn(`No se pudo abrir el paquete local de ${title}:`, error instanceof Error ? error.message : String(error));
      status = "damaged";
    }
  }

  function getStatus() {
    return catalog ? { status, fileName: catalog.assetName, byteLength: catalog.byteLength, progress } : null;
  }

  async function change(action: "download" | "import" | "uninstall", win: BrowserWindow | null) {
    if (!catalog) throw new ApiError(`${title} no se distribuye por separado en esta versión.`);
    if (action !== "download" && downloading) {
      // What the user asks for goes before a download, which may be the automatic one they never started.
      await stopDownload();
    }
    if (changing) throw new ApiError("Ya hay una operación en curso.");
    changing = true;
    try {
      if (action === "uninstall") {
        packages.uninstall(id);
        await activate(active = null);
        for (const key of contents.keys()) served.delete(key);
        contents.clear();
        status = "missing";
        notify(false);
        return getStatus();
      }
      if (status === "active") return getStatus();
      let bytes: Buffer;
      if (action === "import") {
        if (!win) throw new ApiError("No se pudo abrir el selector de archivos.");
        const result = await dialog.showOpenDialog(win, {
          title: `Importar ${title}`, properties: ["openFile"],
          filters: [{ name: "Módulo oficial de NoteVault", extensions: ["nvmodule"] }],
        });
        if (result.canceled || !result.filePaths[0]) return getStatus();
        const fd = fs.openSync(result.filePaths[0], "r");
        try {
          const stat = fs.fstatSync(fd);
          if (!stat.isFile() || stat.size !== catalog.byteLength) throw new ModulePackageIntegrityError();
          bytes = Buffer.alloc(catalog.byteLength);
          let offset = 0;
          while (offset < bytes.length) {
            const count = fs.readSync(fd, bytes, offset, bytes.length - offset, null);
            if (!count) throw new ModulePackageIntegrityError();
            offset += count;
          }
        } finally {
          fs.closeSync(fd);
        }
      } else {
        bytes = readIncluded() ?? await fetchPackage(catalog);
      }
      const prepared = await prepare(bytes);
      packages.install(id, bytes);
      await activate(active = prepared.provider);
      contents = prepared.files;
      for (const [key, bytes] of contents) served.set(key, bytes);
      status = "active";
      notify(true);
      return getStatus();
    } finally {
      changing = false;
    }
  }

  /** Runs something that replaces the data of the module under its feet: it is turned off meanwhile, and reads it again after. */
  async function whileOff(action: () => void): Promise<void> {
    if (!catalog || !active) return action();
    if (changing) throw new ApiError("Ya hay una operación en curso.");
    changing = true;
    try {
      await activate(null);
      notify(false);
      action();
    } finally {
      changing = false;
      await activate(active);
      notify(true);
    }
  }

  /** The user and the automatic update may ask at the same time: both wait for the same download. */
  function download() {
    if (!downloading) {
      cancelDownload = new AbortController();
      downloading = change("download", null).finally(() => { downloading = null; });
    }
    return downloading;
  }

  /** Asking for it by hand also brings back the automatic retry, in case this one fails. */
  function downloadNow() {
    paused = false;
    return download();
  }

  async function stopDownload() {
    cancelDownload.abort();
    await downloading?.catch(() => undefined);
  }

  async function cancel() {
    paused = true;
    await stopDownload();
    return getStatus();
  }

  return { init, status: getStatus, change, whileOff, download: downloadNow, cancel, isOutdated: () => status === "outdated", isPaused: () => paused, update: download };
}
