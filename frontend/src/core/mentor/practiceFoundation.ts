import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import * as crypto from "node:crypto";
import type { Plan } from "./plan.js";
import { writeText } from "../store.js";

/** The explicitly required foundation is separate from later software engineering topics. */
export function foundationProgress(plan: Pick<Plan, "subplans">) {
  const area = plan.subplans.find((s) => s.areaId === "software-engineering");
  if (!area) return { required: false, total: 0, remaining: [] as string[] };
  const topics = area.topics.filter((t) => t.group === "foundation");
  const remaining = topics.filter((t) => !t.completedAt).map((t) => t.title);
  return { required: true, total: topics.length, remaining, subplanId: area.id };
}

const validId = (id: string) => /^[A-Za-z0-9_-]{1,80}$/.test(id);
function configPath(root: string, id: string): string {
  if (!validId(id)) throw new Error("Plan inválido.");
  return path.join(root, ".notevault", "mentor", "daily-project-repositories", `${id}.json`);
}

// `realpathSync.native`: en Windows el JS no expande los nombres cortos 8.3 (`RUNNER~1`) y git devuelve la ruta larga; así las dos coinciden.
function gitRoot(folder: string): string | null {
  try {
    return fs.realpathSync.native(execFileSync("git", ["-C", folder, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 }).trim());
  } catch { return null; }
}

function validLayout(repo: string): boolean {
  try {
    for (const name of ["docs", "src", "tests"]) {
      const stat = fs.lstatSync(path.join(repo, name));
      if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
    }
    const readme = fs.lstatSync(path.join(repo, "README.md"));
    return readme.isFile() && !readme.isSymbolicLink();
  } catch { return false; }
}

export function dailyFoundationStatus(root: string, plan: Pick<Plan, "id" | "subplans">) {
  const progress = foundationProgress(plan);
  if (!progress.required) return { ...progress, ready: true, repo: null as string | null, reason: "" };
  let repo: string | null = null;
  let incompleteLayout = false;
  try {
    const value = JSON.parse(fs.readFileSync(configPath(root, plan.id), "utf8")) as { repo?: unknown };
    if (typeof value.repo === "string" && path.isAbsolute(value.repo)) {
      const selected = fs.realpathSync.native(value.repo);
      if (fs.statSync(selected).isDirectory() && gitRoot(selected) === selected) {
        if (validLayout(selected)) repo = selected;
        else incompleteLayout = true;
      }
    }
  } catch { /* An absent, stale, or malformed binding does not unlock practice. */ }
  const reason = !progress.total ? "La ruta obligatoria de fundamentos aún no tiene temas." : progress.remaining.length ? "Completa los fundamentos de Software Engineering antes de la práctica diaria." : !repo ? (incompleteLayout ? "El repositorio perdió su README o alguna carpeta principal; vuelve a prepararlo." : "Prepara o vincula el repositorio de práctica.") : "";
  return { ...progress, ready: !reason, repo, reason };
}

/** Explicit action on a user-selected folder. Existing files are never overwritten. */
export function prepareDailyRepository(root: string, plan: Pick<Plan, "id" | "subplans">, folder: string) {
  const progress = foundationProgress(plan);
  if (!progress.required || !progress.total || progress.remaining.length) throw new Error("Completa primero los fundamentos obligatorios de Software Engineering.");
  if (!path.isAbsolute(folder)) throw new Error("Selecciona una carpeta absoluta.");
  const repo = fs.realpathSync.native(folder);
  if (!fs.statSync(repo).isDirectory()) throw new Error("Selecciona una carpeta válida.");
  // Detect conflicts before running Git or creating any of the requested folders.
  for (const name of ["docs", "src", "tests", "README.md"]) {
    const candidate = path.join(repo, name);
    if (!fs.existsSync(candidate)) continue;
    const stat = fs.lstatSync(candidate);
    if (stat.isSymbolicLink() || (name === "README.md" ? !stat.isFile() : !stat.isDirectory())) throw new Error(`La ruta ${name} no tiene el tipo esperado.`);
  }
  const existingRoot = gitRoot(repo);
  if (existingRoot && existingRoot !== repo) throw new Error("Selecciona la raíz del repositorio, no una carpeta dentro de otro repositorio.");
  if (!existingRoot) execFileSync("git", ["init", "--quiet", repo], { stdio: "pipe", timeout: 15000 });
  if (gitRoot(repo) !== repo) throw new Error("No se pudo verificar el repositorio Git.");
  for (const name of ["docs", "src", "tests"]) {
    const dir = path.join(repo, name);
    try { fs.mkdirSync(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`La ruta ${name} debe ser una carpeta normal.`);
  }
  const readme = path.join(repo, "README.md");
  try { fs.writeFileSync(readme, `# ${path.basename(repo)}\n\nProyecto de práctica.\n\n- docs/: requisitos y decisiones.\n- src/: código fuente.\n- tests/: pruebas.\n\nCompleta los pasos de instalación y uso para este proyecto.\n`, { encoding: "utf8", flag: "wx" }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  if (!validLayout(repo)) throw new Error("No se pudo verificar la estructura principal del repositorio.");
  const file = configPath(root, plan.id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeText(file, JSON.stringify({ repo }, null, 2) + "\n");
  return dailyFoundationStatus(root, plan);
}

/** A code workspace inside the selected repository; progress notes remain in the vault. */
export function createDailyWorkdir(root: string, plan: Pick<Plan, "id" | "subplans">, input: { date: string; areaKey: string; title: string; description: string; vaultNotes: string }): string {
  const status = dailyFoundationStatus(root, plan);
  if (!status.required || !status.ready || !status.repo) throw new Error(status.reason || "Prepara el repositorio de práctica.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("El proyecto diario necesita una fecha válida.");
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(input.areaKey)) throw new Error("Área de práctica inválida.");
  const hash = crypto.createHash("sha256").update(input.title).digest("hex").slice(0, 12);
  const parts = ["daily-practice", input.date, input.areaKey, hash];
  let dir = status.repo;
  for (const part of parts) {
    dir = path.join(dir, part);
    try { fs.mkdirSync(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("La carpeta de trabajo contiene un enlace o archivo inesperado.");
  }
  const readme = path.join(dir, "README.md");
  const content = `# ${input.title}\n\n${input.description}\n\nÁrea: ${input.areaKey}\nFecha: ${input.date}\n\nEscribe el código y las pruebas de esta práctica en este repositorio. Las notas de planificación y progreso permanecen en la vault de Nottece: ${input.vaultNotes}\n`;
  try { fs.writeFileSync(readme, content, { encoding: "utf8", flag: "wx" }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  return parts.join("/");
}

/** Resolve only existing, non-symlinked folders below the current bound repository. */
export function resolveDailyWorkdir(root: string, plan: Pick<Plan, "id" | "subplans">, relative: string): string {
  const status = dailyFoundationStatus(root, plan);
  if (!status.required || !status.ready || !status.repo) throw new Error(status.reason || "Prepara el repositorio de práctica.");
  const parts = relative.split("/");
  if (parts.length !== 4 || parts[0] !== "daily-practice" || !/^\d{4}-\d{2}-\d{2}$/.test(parts[1]!) || !/^[a-zA-Z0-9_-]{1,80}$/.test(parts[2]!) || !/^[a-f0-9]{12}$/.test(parts[3]!)) throw new Error("Carpeta de práctica inválida.");
  let dir = status.repo;
  for (const part of parts) {
    dir = path.join(dir, part);
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("La carpeta de práctica no es válida.");
  }
  return dir;
}
