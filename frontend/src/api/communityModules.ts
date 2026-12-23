// Installing, updating and removing community modules. It keeps files, never runs them: electron/communityHost.ts does, isolated.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../core/errors.js";
import { writeText } from "../core/store.js";
import type { CommunityEntry, CommunityList, CommunityModule } from "../lib/community.js";
import { MAX_CATALOG_BYTES, parseCatalog, parseEntry, type CommunityCatalog } from "./communityCatalog.js";

export const COMMUNITY_BASE = "https://raw.githubusercontent.com/Lessteps/Nottece_Note_Taking/main/community-modules/";

/** A small file, refusing anything larger than what was announced. */
export async function fetchSmall(url: string, max: number): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "error", cache: "no-cache" });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > max) throw new Error("demasiado grande"); // leaving the loop cancels the download
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export class CommunityModules {
  private catalog: CommunityCatalog;
  private installed: CommunityEntry[];
  private busy = new Set<string>();

  /** `onChange`: a module was installed, updated, removed or withdrawn, and whatever shows it must let go. */
  constructor(private readonly dir: string, private readonly get: (file: string, max: number) => Promise<Buffer>, private readonly onChange: (id: string) => void = () => undefined) {
    this.catalog = { modules: [], blocked: [] };
    this.installed = [];
    try {
      this.catalog = parseCatalog(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
    } catch {
      /* never read yet */
    }
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(dir, "installed.json"), "utf8")) as unknown;
      if (Array.isArray(saved)) this.installed = saved.map(parseEntry).filter((m) => m !== null);
    } catch {
      /* none */
    }
  }

  private file(id: string): string {
    return path.join(this.dir, `${id}.html`);
  }

  private save(next: CommunityEntry[]): void {
    writeText(path.join(this.dir, "installed.json"), JSON.stringify(next, null, 2));
    this.installed = next;
  }

  private isBlocked(entry: CommunityEntry): boolean {
    return this.catalog.blocked.includes(entry.sha256);
  }

  private describe(offered: CommunityEntry | undefined, mine: CommunityEntry | undefined): CommunityModule {
    const update = offered && mine && offered.sha256 !== mine.sha256 && !this.isBlocked(offered);
    const newPermissions = update ? offered.permissions.filter((p) => !mine.permissions.includes(p)) : [];
    const status = !mine ? "missing" : update ? "outdated" : this.isBlocked(mine) ? "blocked" : "active";
    return { ...(offered && (update || !mine) ? offered : mine!), status, newPermissions, canOpen: !!mine && !this.isBlocked(mine) };
  }

  list(): CommunityModule[] {
    const offered = this.catalog.modules.filter((m) => !this.isBlocked(m) || this.installed.some((i) => i.id === m.id));
    const withdrawn = this.installed.filter((i) => !offered.some((m) => m.id === i.id));
    return [...offered.map((m) => this.describe(m, this.installed.find((i) => i.id === m.id))), ...withdrawn.map((m) => this.describe(undefined, m))];
  }

  /** Reads the catalog again and updates what needs no new permission. Without connection, the last known list. */
  async refresh(): Promise<CommunityList> {
    let text: string;
    try {
      text = (await this.get("catalog.json", MAX_CATALOG_BYTES)).toString("utf8");
      const before = this.installed.filter((m) => this.isBlocked(m)).map((m) => m.id);
      this.catalog = parseCatalog(text);
      writeText(path.join(this.dir, "catalog.json"), text);
      for (const m of this.installed) if (this.isBlocked(m) && !before.includes(m.id)) this.onChange(m.id);
    } catch (error) {
      console.warn("community catalog:", error instanceof Error ? error.message : String(error));
      return { modules: this.list(), offline: true };
    }
    for (const { id, sha256, status, newPermissions } of this.list()) {
      if (status !== "outdated" || newPermissions.length) continue;
      await this.install(id, sha256, true).catch((error: Error) => console.warn(`community module ${id} not updated:`, error.message));
    }
    return { modules: this.list(), offline: false };
  }

  /** Installs exactly what the user was shown: `sha256` fixes the file, and with it its permissions. `update`: only if it is still installed. */
  async install(id: string, sha256: string, update = false): Promise<void> {
    const entry = this.catalog.modules.find((m) => m.id === id);
    if (!entry || entry.sha256 !== sha256 || this.isBlocked(entry)) throw new ApiError("Este módulo cambió. Actualiza la Tienda y vuelve a intentarlo.");
    if (update && !this.installed.some((m) => m.id === id)) return; // removed while others were updating
    if (this.busy.has(id)) throw new ApiError("Ya hay una operación en curso.");
    this.busy.add(id);
    try {
      let bytes: Buffer;
      try {
        bytes = await this.get(entry.file, entry.byteLength);
      } catch {
        throw new ApiError("No se pudo descargar el módulo. Revisa tu conexión y vuelve a intentarlo.");
      }
      if (bytes.length !== entry.byteLength || digest(bytes) !== entry.sha256) throw new ApiError("El archivo descargado no es el que se aprobó. No se instaló nada.");
      if (this.isBlocked(entry)) throw new ApiError("Este módulo se retiró de la Tienda.");
      fs.mkdirSync(this.dir, { recursive: true });
      const staged = `${this.file(id)}.new`;
      fs.writeFileSync(staged, bytes);
      fs.renameSync(staged, this.file(id));
      this.save([...this.installed.filter((m) => m.id !== id), entry]);
      this.onChange(id);
    } finally {
      this.busy.delete(id);
    }
  }

  uninstall(id: string): void {
    if (this.busy.has(id)) throw new ApiError("Ya hay una operación en curso.");
    if (!this.installed.some((m) => m.id === id)) return;
    this.save(this.installed.filter((m) => m.id !== id));
    fs.rmSync(this.file(id), { force: true });
    this.onChange(id);
  }

  /** The installed module, only while it may run. */
  running(id: string): CommunityEntry | null {
    const mine = this.installed.find((m) => m.id === id);
    return mine && !this.isBlocked(mine) ? mine : null;
  }

  /** Its page, checked again every time it opens. */
  page(id: string): Buffer | null {
    const mine = this.running(id);
    if (!mine) return null;
    try {
      const bytes = fs.readFileSync(this.file(id));
      return digest(bytes) === mine.sha256 ? bytes : null;
    } catch {
      return null;
    }
  }
}
