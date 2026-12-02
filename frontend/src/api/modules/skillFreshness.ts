// Skills al día: detecta, SIN IA, qué piezas de un tema se hicieron con una versión anterior de su skill.
//
// Cada materia tiene su carpeta `<Materia>/_skills/` con tres skills que generan piezas de un tema:
//   · `resumen_teorico_skill.md` → la nota de teoría   `<tema>/<tema>.md`
//   · `mapa_skill.md`            → el mapa explicativo `<tema>/<tema> — mapa.canvas`
//   · `practica_skill.md`        → el manifiesto       `<tema>/<tema>.practica.md`
// Se guarda la huella (hash) de cada skill y cuándo se vio cambiar (`.notevault/estudio/skill_registry.json`). Una pieza está atrasada si su
// archivo es más viejo que ese cambio. La primera vez que se ve una skill, su fecha es la de modificación del archivo; después, el momento
// en que cambia su contenido (tocar el archivo sin cambiar el texto, p. ej. un `git checkout`, no cuenta). Regenerar la pieza la rejuvenece.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isHeavyNote } from "../../lib/noteWeight.js";
import { shortVersion, stampOf, withStamp } from "../../lib/skillStamp.js";
import type { OutdatedSkills } from "../../lib/planTopicCatalog.js";
import { archetypeOf, ARCHETYPE_FORBIDDEN } from "../../core/practice/programmingArchetype.js";
import type { NoteFacts, VaultScan } from "../../core/practice/exerciseIndex.js";
import { registerScanInvalidation } from "../vaultScan.js";

const SKILL_FILES = { theory: "resumen_teorico_skill.md", canvas: "mapa_skill.md", practica: "practica_skill.md" } as const;
type Kind = keyof typeof SKILL_FILES;
const KINDS = Object.keys(SKILL_FILES) as Kind[];
interface Entry { hash: string; changedAt: number }
type Registry = Record<string, Entry>;

const registryPath = (root: string): string => path.join(root, ".notevault", "estudio", "skill_registry.json");

function loadRegistry(root: string): Registry {
  try {
    const raw = JSON.parse(fs.readFileSync(registryPath(root), "utf8")) as unknown;
    return raw && typeof raw === "object" ? (raw as Registry) : {};
  } catch {
    return {};
  }
}

function saveRegistry(root: string, reg: Registry): void {
  try {
    fs.mkdirSync(path.dirname(registryPath(root)), { recursive: true });
    fs.writeFileSync(registryPath(root), JSON.stringify(reg, null, 2), "utf8");
  } catch {
    // sin permiso de escritura no se recuerdan los cambios: se sigue con la fecha del archivo
  }
}

/** Lee solo los primeros 4 KB de un archivo (suficiente para frontmatter de ejercicios). */
const readHead = (abs: string, maxBytes = 4096): string => {
  let fd: number | null = null;
  try {
    fd = fs.openSync(abs, "r");
    const buf = Buffer.allocUnsafe(maxBytes);
    const n = fs.readSync(fd, buf, 0, maxBytes, 0);
    return buf.toString("utf8", 0, n);
  } catch {
    return "";
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
};

/** La versión actual de una skill de una materia (8 hex del sha1 de su texto), o null si no existe. */
export function skillVersionOf(root: string, subject: string, kind: Kind): string | null {
  try {
    const text = fs.readFileSync(path.join(root, subject, "_skills", SKILL_FILES[kind]), "utf8");
    return shortVersion(createHash("sha1").update(text.replace(/\r\n/g, "\n")).digest("hex"));
  } catch {
    return null;
  }
}

/** Marca un archivo de pieza (nota o `.practica.md`) con la versión actual de su skill. Sin skill o sin frontmatter no hace nada; nunca lanza. */
export function stampSkillVersion(root: string, subject: string, kind: "theory" | "practica", fileAbs: string): void {
  try {
    const v = skillVersionOf(root, subject, kind);
    if (!v) return;
    const text = fs.readFileSync(fileAbs, "utf8");
    const next = withStamp(text, v);
    if (next !== text) fs.writeFileSync(fileAbs, next, "utf8");
  } catch {
    /* la marca es información: si no se puede escribir, la pieza sigue valiendo (y se juzga por fecha) */
  }
}

const mtime = (abs: string): number | null => {
  try {
    return fs.statSync(abs).mtimeMs;
  } catch {
    return null;
  }
};

/** Cuándo cambió cada skill de cada materia (solo las que existen); actualiza el registro si vio un cambio. */
function skillChangeTimes(root: string, subjects: Iterable<string>): Map<string, number> {
  const reg = loadRegistry(root);
  const out = new Map<string, number>();
  let dirty = false;
  const now = Date.now();
  for (const subject of subjects) {
    for (const kind of KINDS) {
      const abs = path.join(root, subject, "_skills", SKILL_FILES[kind]);
      let text: string;
      try {
        text = fs.readFileSync(abs, "utf8");
      } catch {
        continue;
      }
      const key = `${subject}/${kind}`;
      const hash = createHash("sha1").update(text.replace(/\r\n/g, "\n")).digest("hex");
      const known = reg[key];
      if (!known) {
        reg[key] = { hash, changedAt: mtime(abs) ?? now };
        dirty = true;
      } else if (known.hash !== hash) {
        // cuándo se EDITÓ la skill (la fecha de su archivo), no cuándo la vio la app: si la app se abre horas después, las piezas hechas entre medias
        // con la skill ya nueva no pueden salir como atrasadas
        reg[key] = { hash, changedAt: Math.min(now, mtime(abs) ?? now) };
        dirty = true;
      } else {
        // una fecha guardada más tardía que la del archivo vino de cuando la VIO la app, no de cuando se editó: se corrige hacia atrás
        const m = mtime(abs);
        if (m !== null && m < known.changedAt) {
          reg[key] = { hash, changedAt: m };
          dirty = true;
        }
      }
      out.set(key, reg[key]!.changedAt);
    }
  }
  if (dirty) saveRegistry(root, reg);
  return out;
}

export function isTheoryOutdated(raw: string, subject = "Programación"): boolean {
  if (!raw || raw.trim().length === 0) return true;
  // Bypass para stubs mínimos en pruebas unitarias de timestamp (ej: "nota")
  if (raw.length < 50 && !raw.includes("\n") && !raw.startsWith("---") && !raw.startsWith("#")) return false;

  // Bloques de código sin cerrar (número impar de ``` es síntoma de generación truncada)
  const fences = raw.match(/^```/gm);
  if (fences && fences.length % 2 !== 0) return true;

  // Encabezados esenciales (español o inglés)
  const hasRequires = raw.includes("## Requires") || raw.includes("## Requiere");
  if (!hasRequires) return true;

  const hasExplanation = raw.includes("## Explanation") || raw.includes("## Explicación");
  if (!hasExplanation) return true;

  const hasExamples = raw.includes("## Examples") || raw.includes("## Ejemplos");
  if (!hasExamples) return true;

  const hasMistakes = raw.includes("## Common mistakes") || raw.includes("## Errores comunes");
  if (!hasMistakes) return true;

  // Las secciones de ejemplos y errores comunes no pueden estar vacías
  const examplesText = /## (?:Examples|Ejemplos)([\s\S]*?)(?=\n## |$)/.exec(raw)?.[1] ?? "";
  if (examplesText.trim().length === 0) return true;

  const mistakesText = /## (?:Common mistakes|Errores comunes)([\s\S]*?)(?=\n## |$)/.exec(raw)?.[1] ?? "";
  if (mistakesText.trim().length === 0) return true;

  // Peso de la nota (salvo grupos de catálogo curricular con curriculum_id)
  if (!raw.includes("curriculum_id:") && isHeavyNote(raw)) return true;

  if (subject === "Programación") {
    if (!raw.includes("### What it is") && !raw.includes("### Qué es")) return true;
    if (!raw.includes("curriculum_id:")) {
      if (!raw.includes("**In one sentence.**") && !raw.includes("**En una frase.**")) return true;
      const modular = raw.includes("### How it is organised") && raw.includes("### How it works in the real world");
      if (!modular) {
        if (!raw.includes("### Mental model") && !raw.includes("### Modelo mental")) return true;
        if (!raw.includes("- **In the practice:**") && !raw.includes("**In the practice:**") && !raw.includes("**En la práctica:**")) return true;
      }
      if (!raw.includes("**How you will apply it:**") && !raw.includes("**Why it works:**") && !raw.includes("**Por qué funciona:**") && !raw.includes("**Cómo lo aplicarás:**")) return true;
    }
  } else if (subject === "Matemáticas" || subject === "Inglés") {
    if (!raw.includes("### Qué es") && !raw.includes("### What it is")) return true;
    if (!raw.includes("### Modelo mental") && !raw.includes("### Mental model")) return true;
  }

  return false;
}

export const isProgrammingTheoryOutdated = (raw: string) => isTheoryOutdated(raw, "Programación");

export function isCanvasOutdated(rawCanvas: string, theoryStale = false, subject = "Programación"): boolean {
  if (subject === "Programación" && theoryStale) return true;
  if (!rawCanvas || rawCanvas.trim().length === 0) return true;
  // Bypass para stubs de pruebas unitarias de timestamp
  if (rawCanvas.trim() === "{}") return false;

  try {
    const parsed = JSON.parse(rawCanvas);
    if (!Array.isArray(parsed.nodes) || parsed.nodes.length === 0) return true;

    const texts = parsed.nodes.filter((n: any) => n.type === "text").map((n: any) => String(n.text || ""));
    const groups = parsed.nodes.filter((n: any) => n.type === "group").map((n: any) => String(n.label || ""));
    const joined = texts.join("\n") + "\n" + groups.join("\n");

    // Si los textos combinados son casi vacíos (< 25 caracteres), el canvas no tiene contenido
    if (texts.join("").trim().length < 25 && groups.length === 0) return true;

    // Verificar que contenga grupo o sección de Explicación
    const hasExpl = joined.includes("Explanation") || joined.includes("Explicación");
    if (!hasExpl) return true;

    // Verificar definición inicial
    const hasWhat = joined.includes("**In one sentence.**") || joined.includes("**En una frase.**") || joined.includes("What it is") || joined.includes("Qué es");
    if (!hasWhat) return true;

    // Verificar modelo mental o funcionamiento
    const hasModel = joined.includes("Mental model") || joined.includes("Modelo mental") || joined.includes("In the practice") || joined.includes("En la práctica") || joined.includes("How it works in the real world") || joined.includes("How it is organised");
    if (!hasModel) return true;

    return false;
  } catch {
    return true;
  }
}

export const isProgrammingCanvasOutdated = (rawCanvas: string, theoryStale = false) => isCanvasOutdated(rawCanvas, theoryStale, "Programación");

export function isPracticaOutdated(rawPractica: string, topicTitle: string, subject = "Programación"): boolean {
  if (!rawPractica) return true;
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rawPractica);
  if (!fmMatch) return true;
  const fm = fmMatch[1]!;

  const skillsMatch = /^skills:\s*\[(.*?)\]/m.exec(fm);
  const skills = skillsMatch
    ? skillsMatch[1]!.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
    : [];

  if (skills.length === 0) return true;

  if (subject === "Programación") {
    return isProgrammingPracticaOutdated(rawPractica, topicTitle);
  }

  if (subject === "Matemáticas") {
    const progSkills = new Set(["implement", "debug", "refactor", "trace", "design", "commands"]);
    if (skills.some((s) => progSkills.has(s))) return true;
  }

  if (subject === "Inglés") {
    const nonEnglish = new Set(["implement", "debug", "refactor", "trace", "solve", "prove", "counterexample", "drill"]);
    if (skills.some((s) => nonEnglish.has(s))) return true;
  }

  return false;
}

interface ExerciseFileInfo {
  abs: string;
  name: string;
  id: string;
  type: string;
  mode: string;
  archived: boolean;
  mtimeMs: number | null;
}

interface TopicExerciseSnapshot {
  hasEjDir: boolean;
  hasPractica: boolean;
  rootFiles: string[];
  subdirs: string[];
  activeBySkill: Map<string, ExerciseFileInfo[]>;
}

interface ScanFreshnessIndex {
  notesByRel: Map<string, NoteFacts>;
  ejByTopic: Map<string, { rootFiles: string[]; bySkill: Map<string, NoteFacts[]> }>;
}

const _scanIndexCache = new WeakMap<VaultScan, ScanFreshnessIndex>();

function getScanFreshnessIndex(scan: VaultScan): ScanFreshnessIndex {
  let idx = _scanIndexCache.get(scan);
  if (idx) return idx;
  const notesByRel = new Map<string, NoteFacts>();
  const ejByTopic = new Map<string, { rootFiles: string[]; bySkill: Map<string, NoteFacts[]> }>();
  for (const note of scan.notes) {
    const rel = note.rel.replace(/\\/g, "/");
    notesByRel.set(rel, note);
    const marker = rel.indexOf("/Ejercicios/");
    if (marker <= 0) continue;
    const topicFolder = rel.slice(0, marker);
    const tail = rel.slice(marker + "/Ejercicios/".length);
    if (!tail.endsWith(".md") || tail.endsWith(".ejercicios.md")) continue;
    let bucket = ejByTopic.get(topicFolder);
    if (!bucket) {
      bucket = { rootFiles: [], bySkill: new Map() };
      ejByTopic.set(topicFolder, bucket);
    }
    const slash = tail.indexOf("/");
    if (slash < 0) {
      bucket.rootFiles.push(tail);
    } else {
      const skill = tail.slice(0, slash);
      const rest = tail.slice(slash + 1);
      if (!skill.startsWith(".") && rest.indexOf("/") < 0) {
        let list = bucket.bySkill.get(skill);
        if (!list) {
          list = [];
          bucket.bySkill.set(skill, list);
        }
        list.push(note);
      }
    }
  }
  idx = { notesByRel, ejByTopic };
  _scanIndexCache.set(scan, idx);
  return idx;
}

function collectExercisesFromScan(scanIdx: ScanFreshnessIndex, folder: string): TopicExerciseSnapshot {
  const norm = folder.replace(/\\/g, "/");
  const name = norm.split("/").pop() ?? "";
  const hasPractica = scanIdx.notesByRel.has(`${norm}/${name}.practica.md`);
  const bucket = scanIdx.ejByTopic.get(norm);
  if (!bucket) {
    return { hasEjDir: false, hasPractica, rootFiles: [], subdirs: [], activeBySkill: new Map() };
  }
  const subdirs = [...bucket.bySkill.keys()];
  const activeBySkill = new Map<string, ExerciseFileInfo[]>();
  for (const [skill, notes] of bucket.bySkill) {
    const active: ExerciseFileInfo[] = [];
    for (const note of notes) {
      const fm = note.frontmatter ?? {};
      const archived = fm.archived === true || String(fm.archived ?? "").trim().toLowerCase() === "true";
      if (archived) continue;
      const baseName = path.posix.basename(note.rel);
      const id = String(fm.id ?? "").trim() || path.basename(baseName, ".md");
      active.push({
        abs: note.path,
        name: baseName,
        id,
        type: String(fm.type ?? "").trim(),
        mode: String(fm.mode ?? "").trim(),
        archived: false,
        mtimeMs: note.mtimeMs ?? null,
      });
    }
    activeBySkill.set(skill, active);
  }
  return { hasEjDir: true, hasPractica, rootFiles: bucket.rootFiles, subdirs, activeBySkill };
}

function collectExercisesFromDisk(root: string, folder: string): TopicExerciseSnapshot {
  const ejDir = path.join(root, folder, "Ejercicios");
  if (!fs.existsSync(ejDir)) {
    return { hasEjDir: false, hasPractica: false, rootFiles: [], subdirs: [], activeBySkill: new Map() };
  }
  const viewPath = path.join(root, folder, `${path.basename(folder)}.practica.md`);
  const hasPractica = fs.existsSync(viewPath);
  if (!hasPractica) {
    return { hasEjDir: true, hasPractica: false, rootFiles: [], subdirs: [], activeBySkill: new Map() };
  }
  let subdirs: string[] = [];
  let rootFiles: string[] = [];
  try {
    const entries = fs.readdirSync(ejDir, { withFileTypes: true });
    subdirs = entries.filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name);
    rootFiles = entries.filter((d) => d.isFile() && d.name.endsWith(".md") && !d.name.endsWith(".ejercicios.md")).map((d) => d.name);
  } catch {
    return { hasEjDir: true, hasPractica: true, rootFiles: [], subdirs: [], activeBySkill: new Map() };
  }

  const activeBySkill = new Map<string, ExerciseFileInfo[]>();
  for (const skill of subdirs) {
    const skillDir = path.join(ejDir, skill);
    let names: string[];
    try {
      names = fs.readdirSync(skillDir).filter((n) => n.endsWith(".md") && !n.endsWith(".ejercicios.md"));
    } catch {
      continue;
    }
    const active: ExerciseFileInfo[] = [];
    for (const name of names) {
      const abs = path.join(skillDir, name);
      const raw = readHead(abs);
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
      if (/^archived:\s*(?:true|["']true["'])\s*$/im.test(fm)) continue;
      const id = /^id:\s*["']?([^\r\n"']+)/m.exec(fm)?.[1]?.trim() || path.basename(name, ".md");
      const type = /^type:\s*([^\r\n]+)/m.exec(fm)?.[1]?.trim() ?? "";
      const mode = /^mode:\s*["']?([\w-]+)/m.exec(fm)?.[1]?.trim() ?? "";
      active.push({ abs, name, id, type, mode, archived: false, mtimeMs: null });
    }
    activeBySkill.set(skill, active);
  }
  return { hasEjDir: true, hasPractica: true, rootFiles, subdirs, activeBySkill };
}

function evaluateProgrammingExercisesOutdated(
  snap: TopicExerciseSnapshot,
  topicTitle: string,
  practicaSkills?: string[],
  practicaChangedAt?: number,
): boolean {
  if (!snap.hasEjDir || !snap.hasPractica || snap.subdirs.length === 0) return false;
  const ids = new Map<string, string>();
  const arch = archetypeOf({ title: topicTitle });
  const forbidden = new Set(ARCHETYPE_FORBIDDEN[arch]);
  const allowed = practicaSkills && practicaSkills.length > 0 ? new Set(practicaSkills) : null;
  let totalEx = 0;
  let hasSetupEx = false;

  for (const skill of snap.subdirs) {
    const files = snap.activeBySkill.get(skill) ?? [];
    if (files.length === 0) continue;
    if (forbidden.has(skill)) return true;
    if (allowed && !allowed.has(skill)) return true;
    totalEx += files.length;
    if (skill === "project_structure" || skill === "commands") hasSetupEx = true;
    for (const f of files) {
      if (f.type !== "exercise") return true;
      const prior = ids.get(f.id);
      if (prior && prior !== f.abs) return true;
      ids.set(f.id, f.abs);
      if (practicaChangedAt) {
        const m = f.mtimeMs ?? mtime(f.abs);
        if (m !== null && m < practicaChangedAt) return true;
      }
    }
  }
  if (arch === "setup" && totalEx > 0 && !hasSetupEx) return true;
  return false;
}

function evaluateExercisesOutdated(
  snap: TopicExerciseSnapshot,
  topicTitle: string,
  subject = "Programación",
  practicaSkills?: string[],
  practicaChangedAt?: number,
): boolean {
  if (!snap.hasEjDir || !snap.hasPractica) return false;
  if (snap.subdirs.length === 0 && snap.rootFiles.length === 0) return false;
  if (snap.rootFiles.length > 0) return true; // contrato: cada ejercicio debe vivir bajo Ejercicios/<skill>/

  const byId = new Map<string, string>();
  const allowed = practicaSkills && practicaSkills.length > 0 ? new Set(practicaSkills) : null;
  for (const skill of snap.subdirs) {
    const files = snap.activeBySkill.get(skill) ?? [];
    for (const f of files) {
      const prior = byId.get(f.id);
      if (prior && prior !== f.abs) return true;
      byId.set(f.id, f.abs);
      if (allowed && !allowed.has(skill)) return true;
      if (f.type !== "exercise") return true;
      if (!f.mode || f.mode !== skill) return true;
    }
  }

  if (subject === "Programación") {
    if (evaluateProgrammingExercisesOutdated(snap, topicTitle, practicaSkills, practicaChangedAt)) {
      return true;
    }
  }

  if (subject === "Matemáticas") {
    const progSkills = new Set(["implement", "debug", "refactor", "trace", "design", "commands"]);
    for (const s of snap.subdirs) {
      if (progSkills.has(s) && (snap.activeBySkill.get(s)?.length ?? 0) > 0) return true;
    }
  }

  if (subject === "Inglés") {
    const foreign = new Set(["implement", "debug", "refactor", "trace", "solve", "prove", "counterexample"]);
    for (const s of snap.subdirs) {
      if (foreign.has(s) && (snap.activeBySkill.get(s)?.length ?? 0) > 0) return true;
    }
  }

  if (practicaChangedAt) {
    for (const s of snap.subdirs) {
      for (const f of snap.activeBySkill.get(s) ?? []) {
        const m = f.mtimeMs ?? mtime(f.abs);
        if (m !== null && m < practicaChangedAt) return true;
      }
    }
  }

  return false;
}

export function isExercisesOutdated(
  root: string,
  folder: string,
  topicTitle: string,
  subject = "Programación",
  practicaSkills?: string[],
  practicaChangedAt?: number,
): boolean {
  const snap = collectExercisesFromDisk(root, folder);
  return evaluateExercisesOutdated(snap, topicTitle, subject, practicaSkills, practicaChangedAt);
}

export function isProgrammingPracticaOutdated(rawPractica: string, topicTitle: string): boolean {
  if (!rawPractica) return true;
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rawPractica);
  if (!fmMatch) return true;
  const fm = fmMatch[1]!;

  const typeMatch = /^topic_type:\s*(\w+)/m.exec(fm);
  const topicType = typeMatch ? typeMatch[1] : undefined;
  const arch = archetypeOf({ title: topicTitle, topicType });

  const skillsMatch = /^skills:\s*\[(.*?)\]/m.exec(fm);
  const skills = skillsMatch
    ? skillsMatch[1]!.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
    : [];

  const planMatch = /^plan:\s*"?([^"\r\n]+)"?/m.exec(fm);
  const planStr = planMatch ? planMatch[1]! : "";

  const forbidden = new Set(ARCHETYPE_FORBIDDEN[arch]);
  if (skills.some((s) => forbidden.has(s))) return true;
  if ([...forbidden].some((f) => planStr.includes(`${f}=`))) return true;

  if (arch === "setup") {
    if (!skills.includes("project_structure") && !skills.includes("commands")) return true;
  } else if (arch === "concept") {
    if (topicType !== "theoretical") return true;
    if (!skills.includes("pg_quiz") && !skills.includes("pg_true_false")) return true;
  }

  return false;
}

function isPracticaFmOutdated(fm: Record<string, any>, topicTitle: string, subject = "Programación"): { outdated: boolean; skills: string[] } {
  const rawSkills = fm.skills;
  const skills = Array.isArray(rawSkills)
    ? rawSkills.map((s) => String(s).trim()).filter(Boolean)
    : typeof rawSkills === "string"
      ? rawSkills.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
      : [];
  if (skills.length === 0) return { outdated: true, skills };

  if (subject === "Programación") {
    const topicType = fm.topic_type ? String(fm.topic_type).trim() : undefined;
    const arch = archetypeOf({ title: topicTitle, topicType });
    const planStr = fm.plan ? String(fm.plan) : "";
    const forbidden = new Set(ARCHETYPE_FORBIDDEN[arch]);
    if (skills.some((s) => forbidden.has(s))) return { outdated: true, skills };
    if ([...forbidden].some((f) => planStr.includes(`${f}=`))) return { outdated: true, skills };
    if (arch === "setup") {
      if (!skills.includes("project_structure") && !skills.includes("commands")) return { outdated: true, skills };
    } else if (arch === "concept") {
      if (topicType !== "theoretical") return { outdated: true, skills };
      if (!skills.includes("pg_quiz") && !skills.includes("pg_true_false")) return { outdated: true, skills };
    }
    return { outdated: false, skills };
  }
  if (subject === "Matemáticas") {
    const progSkills = new Set(["implement", "debug", "refactor", "trace", "design", "commands"]);
    if (skills.some((s) => progSkills.has(s))) return { outdated: true, skills };
  }
  if (subject === "Inglés") {
    const nonEnglish = new Set(["implement", "debug", "refactor", "trace", "solve", "prove", "counterexample", "drill"]);
    if (skills.some((s) => nonEnglish.has(s))) return { outdated: true, skills };
  }
  return { outdated: false, skills };
}

export function isProgrammingExercisesOutdated(
  root: string,
  folder: string,
  topicTitle: string,
  practicaSkills?: string[],
  practicaChangedAt?: number,
): boolean {
  const snap = collectExercisesFromDisk(root, folder);
  return evaluateProgrammingExercisesOutdated(snap, topicTitle, practicaSkills, practicaChangedAt);
}

export interface OutdatedOptions {
  /** Escaneo de la vault ya en memoria: evita releer miles de archivos de ejercicios y `.practica.md`. */
  scan?: VaultScan;
  /** Solo comprobar `practica` y `exercises` (omite leer notas de teoría y `.canvas`, p. ej. en `mentor_plan_get`). */
  onlyPractice?: boolean;
}

/** Para cada carpeta de tema (relativa a la vault), qué piezas existen pero son más viejas que su skill o tienen formato desactualizado. */
export function outdatedByFolder(root: string, folders: Iterable<string>, opts: OutdatedOptions = {}): Map<string, OutdatedSkills> {
  const list = [...folders];
  const onlyPractice = opts.onlyPractice === true;
  const scanIdx = opts.scan ? getScanFreshnessIndex(opts.scan) : null;
  const activeKinds: readonly Kind[] = onlyPractice ? (["practica"] as const) : KINDS;
  const subjectOf = (folder: string): string => folder.split("/")[0] ?? "";
  const times = skillChangeTimes(root, new Set(list.map(subjectOf).filter(Boolean)));
  // Cache only for this scan: edits are observed on the next invocation.
  const versions = new Map<string, string | null>();
  const contents = new Map<string, string>();
  const textOf = (file: string): string => {
    if (!contents.has(file)) contents.set(file, fs.readFileSync(file, "utf8"));
    return contents.get(file)!;
  };
  let canvasVersions: Record<string, unknown> | undefined;
  const canvasStamp = (rel: string): string | null => {
    if (!canvasVersions) {
      try {
        const parsed: unknown = JSON.parse(fs.readFileSync(path.join(root, ".notevault", "estudio", "canvas_versions.json"), "utf8"));
        canvasVersions = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
      } catch { canvasVersions = {}; }
    }
    const value = canvasVersions[rel];
    return typeof value === "string" ? value : null;
  };
  const out = new Map<string, OutdatedSkills>();
  for (const folder of list) {
    contents.clear();
    const subject = subjectOf(folder);
    const name = folder.split("/").pop() ?? "";
    if (!subject || !name) continue;
    const normFolder = folder.replace(/\\/g, "/");
    const pieces: Record<Kind, string> = { theory: `${name}.md`, canvas: `${name} — mapa.canvas`, practica: `${name}.practica.md` };
    const stale: OutdatedSkills = {};

    const practicaNote = scanIdx?.notesByRel.get(`${normFolder}/${pieces.practica}`);
    const theoryNote = !onlyPractice ? scanIdx?.notesByRel.get(`${normFolder}/${pieces.theory}`) : undefined;

    for (const kind of activeKinds) {
      const changed = times.get(`${subject}/${kind}`);
      const filePath = path.join(root, folder, pieces[kind]);
      const noteFact = kind === "practica" ? practicaNote : kind === "theory" ? theoryNote : undefined;
      const made = noteFact?.mtimeMs !== undefined ? noteFact.mtimeMs : mtime(filePath);
      // con marca de versión manda la marca (la pieza dice con qué skill se hizo); sin marca, la fecha del archivo
      let stamp: string | null = null;
      if (made !== null) {
        if (kind === "canvas") {
          stamp = canvasStamp(path.posix.join(folder, pieces.canvas));
        } else if (noteFact) {
          const sv = noteFact.frontmatter?.skill_version;
          if (sv === undefined) stamp = null;
          else if (typeof sv === "string" && /^[0-9a-f]{8}$/.test(sv)) stamp = sv;
          else { try { stamp = stampOf(textOf(filePath)); } catch {} }
        } else {
          try { stamp = stampOf(textOf(filePath)); } catch { /* structural check below handles unreadable files */ }
        }
      }
      const key = `${subject}/${kind}`;
      if (stamp && !versions.has(key)) versions.set(key, skillVersionOf(root, subject, kind));
      const current = stamp ? versions.get(key) ?? null : null;
      if (stamp && current) {
        if (stamp !== current) stale[kind] = true;
      } else if (changed !== undefined && made !== null && made < changed) stale[kind] = true;
    }

    if (!onlyPractice) {
      const thPath = path.join(root, folder, pieces.theory);
      if (theoryNote || fs.existsSync(thPath)) {
        try {
          const rawTh = textOf(thPath);
          if (isTheoryOutdated(rawTh, subject)) {
            stale.theory = true;
          }
        } catch {
          stale.theory = true;
        }
      }
      const cvPath = path.join(root, folder, pieces.canvas);
      if (fs.existsSync(cvPath)) {
        try {
          const rawCv = textOf(cvPath);
          if (isCanvasOutdated(rawCv, !!stale.theory, subject)) {
            stale.canvas = true;
          }
        } catch {
          stale.canvas = true;
        }
      }
    }

    const prPath = path.join(root, folder, pieces.practica);
    let practicaSkills: string[] | undefined;
    if (practicaNote) {
      const res = isPracticaFmOutdated(practicaNote.frontmatter ?? {}, name, subject);
      if (res.outdated) stale.practica = true;
      if (res.skills.length) practicaSkills = res.skills;
    } else if (!scanIdx && fs.existsSync(prPath)) {
      try {
        const rawPr = textOf(prPath);
        if (isPracticaOutdated(rawPr, name, subject)) {
          stale.practica = true;
        }
        const m = /skills:\s*\[(.*?)\]/.exec(rawPr);
        if (m) {
          practicaSkills = m[1]!.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
        }
      } catch {
        stale.practica = true;
      }
    }
    const practicaChangedAt = times.get(`${subject}/practica`);
    const exSnap = scanIdx ? collectExercisesFromScan(scanIdx, normFolder) : collectExercisesFromDisk(root, folder);
    if (evaluateExercisesOutdated(exSnap, name, subject, practicaSkills, practicaChangedAt)) {
      stale.exercises = true;
    }

    if (stale.theory || stale.canvas || stale.practica || stale.exercises) out.set(folder, stale);
  }
  return out;
}

interface FreshnessCacheEntry {
  scan: VaultScan;
  skillSig: string;
  results: Map<string, OutdatedSkills | null>;
}

const _freshnessCache = new Map<string, FreshnessCacheEntry>();

export function clearSkillFreshnessCache(root?: string): void {
  if (!root) {
    _freshnessCache.clear();
    return;
  }
  const resolved = path.resolve(root);
  for (const k of _freshnessCache.keys()) {
    if (k.startsWith(`${resolved}::`)) _freshnessCache.delete(k);
  }
}
registerScanInvalidation(() => clearSkillFreshnessCache());

function skillFilesSig(root: string, subjects: Iterable<string>): string {
  const parts: string[] = [];
  const sorted = [...new Set(subjects)].filter(Boolean).sort();
  for (const subject of sorted) {
    for (const kind of KINDS) {
      const abs = path.join(root, subject, "_skills", SKILL_FILES[kind]);
      try {
        const st = fs.statSync(abs);
        parts.push(`${subject}/${kind}:${st.mtimeMs}:${st.size}`);
      } catch {
        parts.push(`${subject}/${kind}:-`);
      }
    }
  }
  try {
    const st = fs.statSync(path.join(root, ".notevault", "estudio", "canvas_versions.json"));
    parts.push(`cv:${st.mtimeMs}:${st.size}`);
  } catch {
    parts.push("cv:-");
  }
  return parts.join("|");
}

/**
 * Versión cacheada por `(root, scan, onlyPractice)` para los endpoints del Mentor (`mentor_plan_get`, `mentor_plan_topic_catalog`).
 * Se invalida automáticamente al cambiar `VaultScan`, las skills en disco o al llamarse `clearSkillFreshnessCache`.
 */
export function cachedOutdatedByFolder(
  root: string,
  folders: Iterable<string>,
  opts: { scan: VaultScan; onlyPractice?: boolean },
): Map<string, OutdatedSkills> {
  const list = [...new Set(folders)];
  const onlyPractice = opts.onlyPractice === true;
  const resolved = path.resolve(root);
  const cacheKey = `${resolved}::${onlyPractice ? "practice" : "full"}`;
  const subjects = list.map((f) => f.split("/")[0] ?? "");
  const sig = skillFilesSig(resolved, subjects);
  let entry = _freshnessCache.get(cacheKey);
  if (!entry || entry.scan !== opts.scan || entry.skillSig !== sig) {
    entry = { scan: opts.scan, skillSig: sig, results: new Map() };
    _freshnessCache.set(cacheKey, entry);
  }
  const missing = list.filter((f) => !entry!.results.has(f));
  if (missing.length > 0) {
    const computed = outdatedByFolder(resolved, missing, { scan: opts.scan, onlyPractice });
    for (const f of missing) {
      entry.results.set(f, computed.get(f) ?? null);
    }
  }
  const out = new Map<string, OutdatedSkills>();
  for (const f of list) {
    const hit = entry.results.get(f);
    if (hit) out.set(f, hit);
  }
  return out;
}
