import { ApiError } from "../core/errors.js";
import { DOWNLOAD_CANCELLED } from "../lib/moduleCatalog.js";
import { ModulePackageIntegrityError } from "./optionalModulePackages.js";

export async function downloadOfficialPackage(url: string, size: number, { timeout = 12_000, cancel, onProgress }: {
  timeout?: number;
  cancel?: AbortSignal;
  /** Bytes received so far. */
  onProgress?: (received: number) => void;
} = {}): Promise<Buffer> {
  try {
    const limit = AbortSignal.timeout(timeout);
    const res = await fetch(url, { signal: cancel ? AbortSignal.any([limit, cancel]) : limit });
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 404 || res.status === 410) {
        throw new ApiError("Este módulo aún no está disponible en el catálogo. Puedes instalarlo desde un archivo oficial.");
      }
      throw new Error(`HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const bytes = Buffer.alloc(size);
    let offset = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (offset + chunk.value.length > size) throw new ModulePackageIntegrityError();
        bytes.set(chunk.value, offset);
        offset += chunk.value.length;
        onProgress?.(offset);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    if (offset !== size) throw new ModulePackageIntegrityError();
    return bytes;
  } catch (error) {
    if (cancel?.aborted) throw new ApiError(DOWNLOAD_CANCELLED);
    if (error instanceof ApiError || error instanceof ModulePackageIntegrityError) throw error;
    throw new ApiError("No se pudo descargar el módulo oficial. Puedes reintentar, importarlo desde un archivo o continuar sin módulos.");
  }
}
