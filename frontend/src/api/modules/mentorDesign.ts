// Diseño de los temas de un plan (checklist de la vault, `lib/topicDesign.ts`) a partir de la vault real. SOLO LEE.

import * as fs from "node:fs";
import * as path from "node:path";
import { scanTopicDesigns } from "../../core/mentor/topicDesignScan.js";
import { manifestsFromNotes } from "../../core/practice/topic.js";
import type { TopicDesign } from "../../lib/topicDesign.js";
import type { AppState } from "../appState.js";
import { registerScanInvalidation, SCAN_CACHE_TTL_MS, vaultScan } from "../vaultScan.js";

const _designsCache = new Map<string, { design: TopicDesign; timestamp: number }>();
const _defaultSubjectCache = new Map<string, string>();

export function clearTopicDesignsCache(): void {
  _designsCache.clear();
  _defaultSubjectCache.clear();
}
registerScanInvalidation(clearTopicDesignsCache);

/** Diseño de cada tema de `topics` (carpeta → resultado). Usa el escaneo de la vault (ejercicios, manifiestos) y lee la nota de teoría de cada tema. */
export function designsOf(app: AppState, topics: ReadonlyArray<{ folder: string; title: string; subject?: string }>): Map<string, TopicDesign> {
  const seen = new Set<string>();
  const uniq = topics.filter((t) => (seen.has(t.folder) ? false : (seen.add(t.folder), true)));
  const out = new Map<string, TopicDesign>();
  const missing: typeof uniq = [];
  const now = Date.now();
  for (const t of uniq) {
    const hit = _designsCache.get(`${app.root}::${t.folder}`);
    if (hit && now - hit.timestamp < SCAN_CACHE_TTL_MS) {
      out.set(t.folder, hit.design);
    } else {
      missing.push(t);
    }
  }
  if (missing.length > 0) {
    const scan = vaultScan(app);
    const manifestAt = new Map<string, { path: string; subject: string; fm?: Record<string, any> }>();
    const fmByPath = new Map<string, Record<string, any>>();
    for (const n of scan.notes) fmByPath.set(n.path, n.frontmatter);
    for (const found of manifestsFromNotes(scan.notes)) {
      const folder = app.rel(found.topicFolder).replace(/\\/g, "/");
      if (!manifestAt.has(folder)) manifestAt.set(folder, { path: found.manifestPath, subject: found.manifest.subject, fm: fmByPath.get(found.manifestPath) });
    }
    const fresh = scanTopicDesigns(
      missing.map((t) => {
        const m = manifestAt.get(t.folder);
        return {
          folder: t.folder,
          title: t.title,
          ...(m ? { manifestPath: m.path } : {}),
          ...(m?.fm ? { manifestFrontmatter: m.fm } : {}),
          subject: t.subject ?? m?.subject ?? defaultSubject(app, t.folder),
        };
      }),
      { root: app.root, exercises: scan.exercises },
    );
    for (const [folder, design] of fresh) {
      _designsCache.set(`${app.root}::${folder}`, { design, timestamp: now });
      out.set(folder, design);
    }
  }
  return out;
}

/** Sin manifiesto no se sabe la materia: se usa la del espacio (la carpeta de primer nivel cuyo resumen dice `subject:`). */
function defaultSubject(app: AppState, folder: string): string {
  const top = folder.split("/")[0] ?? "";
  const key = `${app.root}::${top}`;
  const cached = _defaultSubjectCache.get(key);
  if (cached) return cached;
  let subject: string;
  try {
    const head = fs.readFileSync(path.join(app.root, top, `${top}.resumen.md`), "utf-8").slice(0, 800);
    subject = /^subject:\s*["']?([^"'\n]+?)["']?\s*$/m.exec(head)?.[1] ?? "programming";
  } catch {
    subject = /^programaci/i.test(top) ? "programming" : "generic";
  }
  _defaultSubjectCache.set(key, subject);
  return subject;
}
