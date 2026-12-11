import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../../core/errors.js";
import { expandTemplate } from "../../core/templates.js";
import { APP_DATA_DIR } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { oneLine } from "../common.js";
import MEETING from "../optionalModuleCatalog.json";
import { ModulePackageIntegrityError, OptionalModulePackages } from "../optionalModulePackages.js";

// The Markdown is distributed separately; the executable only knows its digest and metadata.
const OFFICIAL_URL = `https://github.com/Lessteps/Nottece_Note_Taking/releases/download/${MEETING.releaseTag}/${MEETING.assetName}`;
const packageStore = (dataDir: string) => new OptionalModulePackages(path.join(dataDir, "module-packages"), [MEETING]);

async function downloadMeetingPackage(): Promise<Buffer> {
  try {
    const res = await fetch(OFFICIAL_URL, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 404 || res.status === 410) {
        throw new ApiError("Este módulo aún no está disponible en el catálogo. Puedes instalarlo desde un archivo oficial.");
      }
      throw new Error(`HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const bytes = Buffer.alloc(MEETING.byteLength);
    let offset = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (offset + chunk.value.length > bytes.length) throw new ModulePackageIntegrityError();
        bytes.set(chunk.value, offset);
        offset += chunk.value.length;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    if (offset !== bytes.length) throw new ModulePackageIntegrityError();
    return bytes;
  } catch (error) {
    if (error instanceof ApiError || error instanceof ModulePackageIntegrityError) throw error;
    throw new ApiError("No se pudo descargar el módulo oficial. Puedes reintentar, importarlo desde un archivo o continuar sin módulos.");
  }
}

interface Preferences {
  enabled: boolean;
  title: string;
}

export function optionalModulesApi(app: AppState, dataDir = APP_DATA_DIR) {
  const packages = packageStore(dataDir);
  const preferencesFile = path.join(dataDir, "acta-reunion.settings.json");

  function readPreferences(): Preferences {
    const defaults = { enabled: true, title: MEETING.name };
    try {
      const raw = JSON.parse(fs.readFileSync(preferencesFile, "utf8")) as Partial<Preferences> | null;
      return {
        enabled: typeof raw?.enabled === "boolean" ? raw.enabled : defaults.enabled,
        title: typeof raw?.title === "string" ? oneLine(raw.title, 60) || defaults.title : defaults.title,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults;
      throw error;
    }
  }

  function savePreferences(next: Preferences): void {
    const staging = fs.mkdtempSync(path.join(dataDir, ".module-settings-"));
    try {
      const file = path.join(staging, "settings.json");
      fs.writeFileSync(file, JSON.stringify(next), "utf8");
      fs.renameSync(file, preferencesFile);
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  }

  function status() {
    const { id, name, description, assetName, byteLength } = MEETING;
    const metadata = { id, name, description, fileName: assetName, byteLength };
    let installed: Buffer | null;
    try {
      installed = packages.read(id);
    } catch (error) {
      if (!(error instanceof ModulePackageIntegrityError)) throw error;
      return { ...metadata, status: "damaged" as const };
    }
    if (!installed) return { ...metadata, status: "missing" as const };
    const { enabled, title } = readPreferences();
    return { ...metadata, status: enabled ? "active" as const : "disabled" as const, title };
  }

  function requirePackage(): Buffer {
    const installed = packages.read(MEETING.id);
    if (!installed) throw new ApiError("Instala el módulo Acta de reunión primero.");
    return installed;
  }

  return {
    optional_module_status: status,
    async optional_module_download() {
      const before = status();
      if (before.status === "missing" || before.status === "damaged") {
        const bytes = await downloadMeetingPackage();
        const current = status();
        if (current.status === "missing" || current.status === "damaged") packages.install(MEETING.id, bytes);
      }
      return status();
    },
    optional_module_install(encoded: unknown) {
      const expectedLength = Math.ceil(MEETING.byteLength / 3) * 4;
      if (typeof encoded !== "string" || encoded.length !== expectedLength) {
        throw new ApiError(`Selecciona el archivo oficial ${MEETING.assetName}.`);
      }
      const bytes = Buffer.from(encoded, "base64");
      packages.install(MEETING.id, bytes);
      return status();
    },
    optional_module_uninstall() {
      packages.uninstall(MEETING.id);
      return status();
    },
    optional_module_enable(enabled: unknown) {
      requirePackage();
      if (typeof enabled !== "boolean") throw new ApiError("Estado de módulo inválido.");
      savePreferences({ ...readPreferences(), enabled });
      return status();
    },
    optional_module_configure(value: unknown) {
      requirePackage();
      const title = typeof value === "string" ? oneLine(value, 60) : "";
      if (!title) throw new ApiError("Escribe un título para el acta.");
      savePreferences({ ...readPreferences(), title });
      return status();
    },
    optional_module_create_note() {
      const installed = requirePackage();
      const { enabled, title } = readPreferences();
      if (!enabled) throw new ApiError("Activa el módulo Acta de reunión primero.");
      const markdown = expandTemplate(installed.toString("utf8"), { title });
      const note = app.vault.createNote(title, app.resolve("", { allowRoot: true }), markdown);
      app.service.index.update(note.path, markdown);
      return { path: app.rel(note.path) };
    },
  };
}
