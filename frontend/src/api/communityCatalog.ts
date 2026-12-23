// The list of approved community modules. It comes from the network: everything is checked, and what is wrong is left out.

import { isOfficialModuleId } from "../lib/moduleCatalog.js";
import { isCommunityPermission, type CommunityEntry } from "../lib/community.js";

export const MAX_MODULE_BYTES = 1024 * 1024;
export const MAX_CATALOG_BYTES = 1024 * 1024;

/** Also the name of a folder and of a host, so: lowercase, digits and hyphens. */
export const isCommunityId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) && id.length >= 3 && id.length <= 40 && !isOfficialModuleId(id) && id !== "acta-reunion";

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
const isSha256 = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** The entry with only its known fields, or null if anything in it is not as it should be. */
export function parseEntry(raw: unknown): CommunityEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, name, description, author, version, permissions, file, byteLength, sha256 } = raw as Record<string, unknown>;
  if (!isCommunityId(id) || !isText(name, 60) || !isText(description, 300) || !isText(author, 60)) return null;
  if (typeof version !== "string" || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) || file !== `${id}/${id}-${version}.html`) return null;
  if (!Array.isArray(permissions) || !permissions.every(isCommunityPermission) || new Set(permissions).size !== permissions.length) return null;
  if (!Number.isSafeInteger(byteLength) || (byteLength as number) < 1 || (byteLength as number) > MAX_MODULE_BYTES || !isSha256(sha256)) return null;
  return { id, name, description, author, version, permissions, file, byteLength: byteLength as number, sha256 };
}

export interface CommunityCatalog {
  modules: CommunityEntry[];
  /** SHA-256 of withdrawn files: a copy already installed stops opening. */
  blocked: string[];
}

/** Throws when it is not a catalog at all; one wrong entry does not hide the others. */
export function parseCatalog(text: string): CommunityCatalog {
  const raw = JSON.parse(text) as { format?: unknown; modules?: unknown; blocked?: unknown } | null;
  if (raw?.format !== 1 || !Array.isArray(raw.modules) || !Array.isArray(raw.blocked)) throw new Error("catálogo de la comunidad inválido");
  const seen = new Set<string>();
  const modules = raw.modules.map(parseEntry).filter((m): m is CommunityEntry => !!m && !seen.has(m.id) && !!seen.add(m.id));
  return { modules, blocked: raw.blocked.filter(isSha256) };
}
