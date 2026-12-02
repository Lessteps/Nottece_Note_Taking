import * as fs from "node:fs";
import * as path from "node:path";
import { PLAN_ID_RE } from "./plan.js";

/** Actualiza solo campos de rutas del plan, preservando propiedades desconocidas. */
export function remapPlanPaths(value: unknown, from: string, to: string): { value: unknown; changed: boolean } {
  let changed = false;
  const old = from.replace(/\\/g, "/").replace(/\/$/, "");
  const next = to.replace(/\\/g, "/").replace(/\/$/, "");
  if (!old || !next || old === next) return { value, changed };
  const relocate = (s: string): string => {
    const normalized = s.replace(/\\/g, "/");
    if (normalized !== old && !normalized.startsWith(`${old}/`)) return s;
    changed = true;
    return next + normalized.slice(old.length);
  };
  const walk = (item: unknown, key = ""): unknown => {
    if (typeof item === "string") return ["folder", "path", "rel", "topic", "topicFolder", "requires", "topics"].includes(key) ? relocate(item) : item;
    if (Array.isArray(item)) return item.map((v) => walk(v, key));
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, walk(v, k)]));
    return item;
  };
  return { value: walk(value), changed };
}

/** Sincroniza planes legibles; ante un fallo restaura los escritos antes de fallar. */
export function syncPlanFolderMove(root: string, from: string, to: string): number {
  const dir = path.join(root, ".notevault", "mentor", "plans");
  if (!fs.existsSync(dir)) return 0;
  const updates: Array<{ file: string; before: string; after: string }> = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".json") || !PLAN_ID_RE.test(name.slice(0, -5))) continue;
    const file = path.join(dir, name);
    const before = fs.readFileSync(file, "utf8");
    const plan = JSON.parse(before) as Record<string, unknown>;
    const mapped = remapPlanPaths(plan, from, to);
    if (mapped.changed) updates.push({ file, before, after: JSON.stringify({ ...mapped.value as object, updatedAt: new Date().toISOString() }, null, 2) });
  }
  const written: typeof updates = [];
  try {
    for (const update of updates) { written.push(update); fs.writeFileSync(update.file, update.after, "utf8"); }
  } catch (error) {
    for (const update of written.reverse()) fs.writeFileSync(update.file, update.before, "utf8");
    throw error;
  }
  return updates.length;
}
