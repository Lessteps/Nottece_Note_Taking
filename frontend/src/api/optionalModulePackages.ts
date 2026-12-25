import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { gunzipSync } from "node:zlib";

interface PackageEntry {
  id: string;
  sha256: string;
}

export class ModulePackageIntegrityError extends Error {
  constructor() {
    super("No se pudo verificar la integridad del paquete del módulo.");
  }
}

/** Largest content a package may unpack to. */
export const MAX_PACKAGE_CONTENT = 96 * 1024 * 1024;

/** Stores package bytes only. The caller supplies the trusted catalog and a
 * dedicated app-data directory, separate from vaults and module preferences. */
export class OptionalModulePackages {
  private readonly digests = new Map<string, string>();

  constructor(private readonly directory: string, catalog: readonly PackageEntry[]) {
    for (const { id, sha256 } of catalog) {
      if (!/^[a-z][a-z0-9-]*$/.test(id) || !/^[a-f0-9]{64}$/.test(sha256) || this.digests.has(id)) {
        throw new Error("Entrada inválida en el catálogo de módulos.");
      }
      this.digests.set(id, sha256);
    }
  }

  private locate(id: string): { file: string; sha256: string } {
    const sha256 = this.digests.get(id);
    if (!sha256) throw new Error("El módulo no está en el catálogo oficial.");
    return { file: path.join(this.directory, `${id}.pkg`), sha256 };
  }

  private verify(bytes: Uint8Array, sha256: string): void {
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
      throw new ModulePackageIntegrityError();
    }
  }

  validate(id: string, bytes: Uint8Array): void {
    this.verify(bytes, this.locate(id).sha256);
  }

  read(id: string): Buffer | null {
    const { file, sha256 } = this.locate(id);
    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    this.verify(bytes, sha256);
    return bytes;
  }

  /**
   * True when the stored file is a whole package, only not the one this version of the app accepts: it was
   * installed by another version. Its content is never trusted; this only tells "update" from "damaged".
   */
  hasOtherVersion(id: string): boolean {
    const { file, sha256 } = this.locate(id);
    try {
      const bytes = fs.readFileSync(file);
      if (createHash("sha256").update(bytes).digest("hex") === sha256) return false;
      // gzip carries a checksum: a cut or altered file does not unpack.
      const content = JSON.parse(gunzipSync(bytes, { maxOutputLength: MAX_PACKAGE_CONTENT }).toString("utf8")) as { format?: unknown } | null;
      return content?.format === 1;
    } catch {
      return false;
    }
  }

  install(id: string, bytes: Uint8Array): void {
    const { file, sha256 } = this.locate(id);
    const snapshot = Buffer.from(bytes);
    this.verify(snapshot, sha256);
    fs.mkdirSync(this.directory, { recursive: true });
    const staging = fs.mkdtempSync(path.join(this.directory, ".install-"));
    try {
      const stagedFile = path.join(staging, "package");
      fs.writeFileSync(stagedFile, snapshot, { flag: "wx" });
      fs.renameSync(stagedFile, file);
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  }

  /**
   * The package to open for a module that travels inside the installer. It is installed the first time, and put back
   * when the stored one is damaged or belongs to another version; not after the user removed it.
   */
  readIncluded(id: string, included: Uint8Array, removed: boolean): Buffer | null {
    try {
      const stored = this.read(id);
      if (stored || removed) return stored;
    } catch (error) {
      // One that cannot be read does not leave the user without the module either.
      if (removed && !(error instanceof ModulePackageIntegrityError)) throw error;
    }
    this.validate(id, included);
    try {
      this.install(id, included);
    } catch (error) {
      console.warn("included module not stored:", error); // no space or no permission: it still opens
    }
    return Buffer.from(included);
  }

  uninstall(id: string): void {
    const { file } = this.locate(id);
    fs.rmSync(file, { force: true });
  }
}
