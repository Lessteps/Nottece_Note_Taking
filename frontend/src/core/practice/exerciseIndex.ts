/**
 * Index of the vault's practice notes (and of notes that carry concept cards).
 *
 * Reads only frontmatter for exercises; results are cached per file by mtime and size so
 * refreshing the Estudio hub costs one stat per note after the first scan.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { parseFrontmatter } from "../frontmatter.js";
import { disciplineFor, normalizeSkillCode } from "./disciplineCatalog.js";
import { isPracticeFrontmatter } from "./exerciseNote.js";
import { modeFor } from "./modes.js";

export const GROUP_FOLDERS = new Set([
  "ejercicios",
  "exercises",
  "demostraciones",
  "proofs",
  "practica",
  "pr\u00e1ctica",
]);

// Exercises without an explicit `skill:` are placed in a skill by what they train.
export const MODE_SKILLS: Record<string, Record<string, string>> = {
  math_general: {
    prove: "01",
    solve: "02",
    process: "02",
    explain: "03",
    counterexample: "04",
    true_false: "04",
    find_error: "04",
  },
};

export const DRILL_SKILLS: Record<string, string> = {
  arithmetic: "01",
  fractions: "02",
  powers: "03",
  percent: "04",
  derivatives: "05",
};

const _CARDS_RE = /^##\s+(tarjetas|cards|flashcards)\s*$/im;
const _FENCE_RE = /^\s*(```|~~~)/;

/**
 * Extract only the `## Cards` / `## Tarjetas` / `## Flashcards` section instead of retaining the
 * entire 8–12 KB theory note in `_cache` and `VaultScan.card_notes` (~90% memory reduction).
 */
export function extractCardsSection(text: string): string {
  if (!_CARDS_RE.test(text)) return "";
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inside = false;
  let fence = false;
  for (const line of lines) {
    if (_FENCE_RE.test(line)) fence = !fence;
    if (!fence && line.startsWith("## ") && !line.startsWith("### ")) {
      if (inside) break;
      const head = line.slice(3).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      if (head === "tarjetas" || head === "cards" || head === "flashcards") {
        inside = true;
        out.push(line);
      }
      continue;
    }
    if (!fence && line.startsWith("# ") && inside) break;
    if (inside) out.push(line);
  }
  return out.length > 1 ? out.join("\n") : "";
}
const _TRUE = new Set(["true", "yes", "si", "s\u00ed", "1"]);

export interface ExerciseRef {
  path: string;
  rel: string;
  note_id: string;
  title: string;
  subject: string;
  discipline: string;
  skill: string;
  mode: string;
  difficulty: number;
  concept: string;
  chapter: string;
  chapter_title: string;
  integration: boolean;
}

export interface CardNote {
  path: string;
  rel: string;
  concept_id: string;
  title: string;
  subject: string;
  frontmatter: Record<string, any>;
  text: string;
}

/** A note as the scan saw it: enough to classify it without reading it again. */
export interface NoteFacts {
  path: string;
  rel: string;
  frontmatter: Record<string, any>;
  /** Last modified timestamp in ms, captured during the scan's stat call. */
  mtimeMs?: number;
}

export class VaultScan {
  exercises: ExerciseRef[] = [];
  card_notes: CardNote[] = [];
  /**
   * Every note the scan read, with its frontmatter: the cheap source for
   * vault-wide questions ("which notes are topic manifests?"). `card_notes` is not
   * a substitute — it only holds notes that carry cards.
   */
  notes: NoteFacts[] = [];

  get cardNotes(): CardNote[] {
    return this.card_notes;
  }

  set cardNotes(val: CardNote[]) {
    this.card_notes = val;
  }

  by_id(): Record<string, ExerciseRef> {
    const res: Record<string, ExerciseRef> = {};
    for (const e of this.exercises) {
      res[e.note_id] = e;
    }
    return res;
  }

  byId(): Record<string, ExerciseRef> {
    return this.by_id();
  }
}

function _int(value: any, fallback: number): number {
  const n = parseInt(String(value), 10);
  return Number.isNaN(n) ? fallback : n;
}

export function isTrue(value: any): boolean {
  if (value === true) return true;
  return _TRUE.has(String(value ?? "").trim().toLowerCase());
}

export function skillKey(
  discipline: string,
  mode: string,
  skill: string = "",
  drill: string = ""
): string {
  const code = normalizeSkillCode(skill);
  if (code) return code;
  if (discipline === "math_drill") {
    return DRILL_SKILLS[String(drill || "").toLowerCase()] || "";
  }
  return MODE_SKILLS[discipline]?.[mode] || "";
}

function _chapter(filePath: string, vaultRoot: string): [string, string] {
  let folder = path.dirname(filePath);
  const base = path.basename(folder).toLowerCase();
  if (GROUP_FOLDERS.has(base) && path.resolve(folder) !== path.resolve(vaultRoot)) {
    folder = path.dirname(folder);
  }
  let rel: string;
  try {
    rel = path.relative(vaultRoot, folder).replace(/\\/g, "/");
  } catch {
    rel = folder.replace(/\\/g, "/");
  }
  const key = rel === "" ? "." : rel;
  const folderName = path.basename(folder) || "Vault";
  return [key, folderName];
}

function _isIntegration(fm: Record<string, any>): boolean {
  const skills = fm.skills;
  const meta = String(fm.meta ?? "").trim();
  const practice = String(fm.practice ?? "").trim().toLowerCase();
  return (
    isTrue(fm.integration) ||
    meta === "2" ||
    practice === "integracion" ||
    practice === "integraci\u00f3n" ||
    (Array.isArray(skills) && skills.length >= 2)
  );
}

export function exerciseRef(
  filePath: string,
  vaultRoot: string,
  fm: Record<string, any>
): ExerciseRef {
  const normalizedPath = path.resolve(filePath);
  const discipline = disciplineFor(fm).id;
  const mode = modeFor(fm).id;
  const [chapter, chapterTitle] = _chapter(normalizedPath, vaultRoot);
  let rel: string;
  try {
    rel = path.relative(vaultRoot, normalizedPath).replace(/\\/g, "/");
  } catch {
    rel = normalizedPath.replace(/\\/g, "/");
  }
  const stem = path.basename(normalizedPath, path.extname(normalizedPath));

  return {
    path: normalizedPath,
    rel,
    note_id: String(fm.id ?? "").trim() || stem,
    title: String(fm.title ?? "").trim() || stem,
    subject: String(fm.subject ?? "general").trim().toLowerCase(),
    discipline,
    skill: skillKey(discipline, mode, fm.skill, fm.drill),
    mode,
    difficulty: Math.max(1, Math.min(5, _int(fm.difficulty, 2))),
    concept: String(fm.concept ?? "").trim(),
    chapter,
    chapter_title: chapterTitle,
    integration: _isIntegration(fm),
  };
}

type CacheStamp = [number, number]; // [mtimeMs, size]
type CacheEntry = [Record<string, any>, string]; // [frontmatter, textIfCards]
const _cache = new Map<string, [CacheStamp, CacheEntry]>();
const _diskHydrated = new Set<string>();
const DISK_CACHE_MIN_NOTES = 200;

export function clearExerciseIndexCache(): void {
  _cache.clear();
  _diskHydrated.clear();
}

/**
 * Evict only cached entries inside `prefixAbs` (e.g. one regenerated topic folder) instead of
 * wiping the entire 12,000+ note cache and forcing a full synchronous disk re-read on Electron's main thread.
 */
export function evictExerciseIndexPrefix(prefixAbs: string): void {
  if (!prefixAbs) return;
  const resolved = path.resolve(prefixAbs);
  const norm = process.platform === "win32" ? resolved.toLowerCase() : resolved;
  const withSep = norm.endsWith(path.sep) ? norm : norm + path.sep;
  for (const key of _cache.keys()) {
    const k = process.platform === "win32" ? key.toLowerCase() : key;
    if (k === norm || k.startsWith(withSep)) {
      _cache.delete(key);
    }
  }
}

function diskCachePath(resolvedRoot: string): string {
  return path.join(resolvedRoot, ".notevault", "cache", "exercise_index_v1.json");
}

async function hydrateDiskCache(resolvedRoot: string): Promise<void> {
  if (_diskHydrated.has(resolvedRoot)) return;
  _diskHydrated.add(resolvedRoot);
  try {
    const raw = await fs.promises.readFile(diskCachePath(resolvedRoot), "utf-8");
    const parsed = JSON.parse(raw) as { v?: number; entries?: Record<string, [number, number, Record<string, any>, boolean]> };
    if (parsed?.v !== 1 || !parsed.entries || typeof parsed.entries !== "object") return;
    for (const [filePath, row] of Object.entries(parsed.entries)) {
      if (!Array.isArray(row) || row.length < 4) continue;
      const [mtimeMs, size, fm, hasCards] = row;
      // Only hydrate notes without cards (card notes need their full text loaded on demand).
      if (hasCards || _cache.has(filePath)) continue;
      _cache.set(filePath, [[mtimeMs, size], [fm && typeof fm === "object" ? fm : {}, ""]]);
    }
  } catch {
    /* missing or corrupt cache: fall back to normal scan */
  }
}

function persistDiskCacheSoon(resolvedRoot: string, scannedPaths: readonly string[]): void {
  if (scannedPaths.length < DISK_CACHE_MIN_NOTES) return;
  const entries: Record<string, [number, number, Record<string, any>, boolean]> = {};
  for (const p of scannedPaths) {
    const abs = path.resolve(p);
    const hit = _cache.get(abs);
    if (!hit) continue;
    const [[mtimeMs, size], [fm, text]] = hit;
    entries[abs] = [mtimeMs, size, fm, text.length > 0];
  }
  const file = diskCachePath(resolvedRoot);
  void fs.promises
    .mkdir(path.dirname(file), { recursive: true })
    .then(() => fs.promises.writeFile(file, JSON.stringify({ v: 1, entries }), "utf-8"))
    .catch(() => {
      /* read-only vault or transient I/O error: cache is optional */
    });
}

function extractFrontmatterFast(text: string): Record<string, any> {
  if (!text.startsWith("---")) return {};
  try {
    const end = text.indexOf("\n---", 3);
    const head = end >= 0 ? text.slice(0, end + 6) : text.slice(0, 8192);
    const [data] = parseFrontmatter(head);
    return typeof data === "object" && data !== null ? (data as Record<string, any>) : {};
  } catch {
    return {};
  }
}

function winLongPath(p: string): string {
  if (process.platform !== "win32" || p.startsWith("\\\\?\\")) return p;
  const resolved = path.resolve(p);
  if (resolved.length < 248) return resolved;
  return resolved.startsWith("\\\\") ? `\\\\?\\UNC\\${resolved.slice(2)}` : `\\\\?\\${resolved}`;
}

async function _readAsync(filePath: string): Promise<{ entry: CacheEntry; mtimeMs: number; missed: boolean } | null> {
  const fsPath = winLongPath(filePath);
  let st: fs.Stats;
  try {
    st = await fs.promises.stat(fsPath);
  } catch {
    return null;
  }
  const stamp: CacheStamp = [st.mtimeMs, st.size];
  const hit = _cache.get(filePath);
  if (hit && hit[0][0] === stamp[0] && hit[0][1] === stamp[1]) {
    return { entry: hit[1], mtimeMs: st.mtimeMs, missed: false };
  }

  let text: string;
  try {
    text = await fs.promises.readFile(fsPath, "utf-8");
  } catch {
    return null;
  }

  const fm = extractFrontmatterFast(text);
  const cardsText = extractCardsSection(text);
  const entry: CacheEntry = [fm, cardsText];
  _cache.set(filePath, [stamp, entry]);
  return { entry, mtimeMs: st.mtimeMs, missed: true };
}

/**
 * Read `paths` into the per-file cache asynchronously in parallel batches.
 * `fs.promises` runs on libuv's worker pool, keeping Electron's main thread responsive
 * without paying Windows' 15.6ms `setTimeout(0)` timer penalty per batch.
 */
export async function warmNoteCache(paths: Iterable<string>, batch = 128): Promise<number> {
  const list = Array.isArray(paths) ? paths : Array.from(paths);
  let read = 0;
  for (let i = 0; i < list.length; i += batch) {
    const chunk = list.slice(i, i + batch);
    await Promise.all(chunk.map((p) => _readAsync(path.resolve(p))));
    read += chunk.length;
  }
  return read;
}

/** Non-blocking variant of `scanVault` using parallel async I/O. */
export async function scanVaultAsync(
  vaultRoot: string,
  paths: Iterable<string>,
  batch = 128
): Promise<VaultScan> {
  const resolvedRoot = path.resolve(vaultRoot);
  const scan = new VaultScan();
  const list = Array.isArray(paths) ? paths : Array.from(paths);
  if (list.length >= DISK_CACHE_MIN_NOTES) {
    await hydrateDiskCache(resolvedRoot);
  }
  let dirty = false;

  for (let i = 0; i < list.length; i += batch) {
    const chunk = list.slice(i, i + batch);
    const entries = await Promise.all(
      chunk.map(async (p) => {
        const absPath = path.resolve(p);
        const res = await _readAsync(absPath);
        return res ? { absPath, ...res } : null;
      })
    );
    for (const item of entries) {
      if (!item) continue;
      if (item.missed) dirty = true;
      const { absPath, entry, mtimeMs } = item;
      const [fm, text] = entry;
      const rel = (() => {
        try {
          return path.relative(resolvedRoot, absPath).replace(/\\/g, "/");
        } catch {
          return absPath.replace(/\\/g, "/");
        }
      })();
      scan.notes.push({ path: absPath, rel, frontmatter: fm, mtimeMs });
      if (isPracticeFrontmatter(fm)) {
        if (!isTrue(fm.archived)) scan.exercises.push(exerciseRef(absPath, resolvedRoot, fm));
      } else if (text) {
        const stem = path.basename(absPath, path.extname(absPath));
        scan.card_notes.push({
          path: absPath,
          rel,
          concept_id: String(fm.id ?? "").trim() || stem,
          title: String(fm.title ?? "").trim() || stem,
          subject: String(fm.subject ?? "general").trim().toLowerCase(),
          frontmatter: fm,
          text,
        });
      }
    }
  }

  scan.exercises.sort((a, b) => a.rel.toLowerCase().localeCompare(b.rel.toLowerCase()));
  scan.card_notes.sort((a, b) => a.rel.toLowerCase().localeCompare(b.rel.toLowerCase()));
  if (dirty) persistDiskCacheSoon(resolvedRoot, list);
  return scan;
}

function _read(filePath: string): { entry: CacheEntry; mtimeMs: number } | null {
  const fsPath = winLongPath(filePath);
  let st: fs.Stats;
  try {
    st = fs.statSync(fsPath);
  } catch {
    return null;
  }
  const stamp: CacheStamp = [st.mtimeMs, st.size];
  const hit = _cache.get(filePath);
  if (hit && hit[0][0] === stamp[0] && hit[0][1] === stamp[1]) {
    return { entry: hit[1], mtimeMs: st.mtimeMs };
  }

  let text: string;
  try {
    text = fs.readFileSync(fsPath, "utf-8");
  } catch {
    return null;
  }

  const fm = extractFrontmatterFast(text);
  const cardsText = extractCardsSection(text);
  const entry: CacheEntry = [fm, cardsText];
  _cache.set(filePath, [stamp, entry]);
  return { entry, mtimeMs: st.mtimeMs };
}

export function scanVault(vaultRoot: string, paths: Iterable<string>): VaultScan {
  const resolvedRoot = path.resolve(vaultRoot);
  const scan = new VaultScan();

  for (const p of paths) {
    const absPath = path.resolve(p);
    const res = _read(absPath);
    if (!res) continue;

    const { entry, mtimeMs } = res;
    const [fm, text] = entry;
    const rel = (() => {
      try {
        return path.relative(resolvedRoot, absPath).replace(/\\/g, "/");
      } catch {
        return absPath.replace(/\\/g, "/");
      }
    })();
    scan.notes.push({ path: absPath, rel, frontmatter: fm, mtimeMs });
    if (isPracticeFrontmatter(fm)) {
      if (!isTrue(fm.archived)) scan.exercises.push(exerciseRef(absPath, resolvedRoot, fm));
    } else if (text) {
      const stem = path.basename(absPath, path.extname(absPath));
      scan.card_notes.push({
        path: absPath,
        rel,
        concept_id: String(fm.id ?? "").trim() || stem,
        title: String(fm.title ?? "").trim() || stem,
        subject: String(fm.subject ?? "general").trim().toLowerCase(),
        frontmatter: fm,
        text,
      });
    }
  }

  scan.exercises.sort((a, b) => a.rel.toLowerCase().localeCompare(b.rel.toLowerCase()));
  scan.card_notes.sort((a, b) => a.rel.toLowerCase().localeCompare(b.rel.toLowerCase()));
  return scan;
}
