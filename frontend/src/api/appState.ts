// Ported from the non-module core of notevault_app/webapp/api.py (NoteVaultApi).
//
// Shared state and path plumbing behind every API module. Paths coming from
// the UI are vault-relative POSIX strings; resolve() turns them into real
// paths and refuses anything that escapes the vault or touches internal
// folders. The Python bridge used a per-call lock because pywebview ran each
// call on its own thread; the Electron main process is single-threaded, so no
// lock is needed.

import * as fs from "node:fs";
import * as path from "node:path";
import type { AssistantSkill } from "../core/assistantSkill.js";
import type { WebUse } from "./webTask.js";
import type { DesktopHost } from "../core/desktopHost.js";
import { ApiError } from "../core/errors.js";
import { kindFor } from "../core/fileKinds.js";
import { dumpFrontmatter } from "../core/frontmatter.js";
import { NotesService } from "../core/notesService.js";
import { VaultManager } from "../core/vaultManager.js";
import { UsageMeter, WebStore } from "../core/webStore.js";
import { Managers } from "./context.js";
import { exerciseProvider, type ExerciseProvider } from "./exerciseProvider.js";
import { financeProvider, type FinanceProvider } from "./financeProvider.js";
import { nutritionProvider, type NutritionProvider } from "./nutritionProvider.js";
import { goalsProvider, type GoalsProvider } from "./goalsProvider.js";
import { habitsProvider, type HabitsProvider } from "./habitsProvider.js";
import { mentorProvider, type MentorProvider } from "./mentorProvider.js";
import { projectsProvider, type ProjectsProvider } from "./projectsProvider.js";
import { tasksProvider, type TasksProvider } from "./tasksProvider.js";
import { notesProvider, type NotesProvider } from "./notesProvider.js";
import { playerProvider, type PlayerProvider } from "./playerProvider.js";
import { webProvider, type WebProvider } from "./webProvider.js";
import { practiceLookupFor } from "./practiceLookup.js";
import { topicLookupFor } from "./topicLookup.js";

export const MAX_WRITE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"]);
export const API_VERSION = 1;

export interface AppStateOptions {
  exerciseEnabled?: boolean;
}

export interface ResolveOpts {
  mustExist?: boolean;
  allowRoot?: boolean;
}

/** Frontmatter can hold dates and other YAML types; JSON cannot. */
export function jsonSafe(value: unknown): unknown {
  if (
    value === null ||
    value === undefined ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value ?? null;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value instanceof Set) return [...value].map(jsonSafe);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[String(k)] = jsonSafe(v);
    }
    return out;
  }
  return String(value);
}

/** Replace (or add, or remove when null) top-level frontmatter keys, leaving
 * every other line exactly as it was, nested YAML included. */
export function setFrontmatterKeys(text: string, updates: Record<string, unknown>): string {
  // A vault on Windows holds CRLF files (git with autocrlf, editors, Syncthing).
  // Splitting on "\n" would leave the \r glued to every content line, and
  // re-joining with "\n" would hand back a file that is half CRLF, half LF.
  // Work in \n internally, then restore whatever the note came in with.
  const crlf = text.includes("\r\n");
  const lines = (crlf ? text.replace(/\r\n/g, "\n") : text).split("\n");
  let end: number | null = null;
  if (lines.length && lines[0]!.trim() === "---") {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i]!.trim() === "---") {
        end = i;
        break;
      }
    }
  }
  let head: string[];
  let body: string[];
  if (end === null) {
    head = [];
    body = lines;
  } else {
    head = lines.slice(1, end);
    body = lines.slice(end + 1);
  }
  const keep: string[] = [];
  let skipping = false;
  for (const ln of head) {
    let key: string | null = null;
    if (ln && !/^\s/.test(ln) && ln.includes(":")) {
      key = ln.split(":", 1)[0]!.trim();
    }
    if (key !== null) {
      skipping = key in updates;
    } else if (ln.trim().startsWith("- ") || (/^\s/.test(ln) && ln.trim())) {
      // continuation of the previous key
    } else {
      skipping = false;
    }
    if (!skipping) keep.push(ln);
  }
  const newKeys = Object.keys(updates).filter((k) => updates[k] !== null && updates[k] !== undefined);
  let added: string[] = [];
  if (newKeys.length) {
    const obj: Record<string, unknown> = {};
    for (const k of newKeys) obj[k] = updates[k];
    added = dumpFrontmatter(obj).split("\n").slice(1, -2);
  }
  const newHead = [...keep, ...added];
  const out = newHead.length ? ["---", ...newHead, "---", ...body].join("\n") : body.join("\n");
  return crlf ? out.replace(/\n/g, "\r\n") : out;
}

export class AppState {
  vault!: VaultManager;
  service!: NotesService;
  root!: string;
  window: unknown = null;
  unsaved = 0;
  closeOk = false;
  /** Host lifecycle hook, e.g. to move a file watcher when the active vault changes. */
  onVaultOpened?: (root: string) => void;
  /** What the chat can do with the modules installed right now. The registry fills it in. */
  skills: () => AssistantSkill[] = () => [];
  /** What only the desktop process can do; missing outside it. */
  host?: DesktopHost;
  /** What the chat is doing in the browser. */
  web: WebUse = {};
  private managers: Managers | null = null;
  private exercise: ExerciseProvider | null;
  private finance: FinanceProvider | null = financeProvider;
  private nutrition: NutritionProvider | null = nutritionProvider;
  private goals: GoalsProvider | null = goalsProvider;
  private habits: HabitsProvider | null = habitsProvider;
  private mentor: MentorProvider | null = mentorProvider;
  private projects: ProjectsProvider | null = projectsProvider;
  private tasks: TasksProvider | null = tasksProvider;
  notesProvider: NotesProvider | null = notesProvider;
  playerProvider: PlayerProvider | null = playerProvider;
  webProvider: WebProvider | null = webProvider;
  private meter: UsageMeter | null = null;
  /** The voice dictation add-on is installed. */
  dictation = false;

  constructor(vaultPath: string, { exerciseEnabled = true }: AppStateOptions = {}) {
    this.exercise = exerciseEnabled ? exerciseProvider : null;
    this.open(vaultPath);
  }

  /** The time per site of the browser. A single one: what it has not written yet counts for everybody who asks. */
  get webMeter(): UsageMeter {
    if (this.meter?.store?.root !== this.root) {
      const before = this.meter;
      this.meter = new UsageMeter(new WebStore(this.root));
      try {
        before?.flush();
      } catch {
        // That vault is gone, and its last seconds with it.
      }
    }
    return this.meter!;
  }

  get exerciseProvider(): ExerciseProvider | null {
    return this.exercise;
  }

  setExerciseProvider(provider: ExerciseProvider | null): void {
    if (this.exercise === provider) return;
    this.exercise = provider;
    this.managers = null;
  }

  get financeProvider(): FinanceProvider | null {
    return this.finance;
  }

  setFinanceProvider(provider: FinanceProvider | null): void {
    if (this.finance === provider) return;
    this.finance = provider;
    this.managers = null;
  }

  get nutritionProvider(): NutritionProvider | null {
    return this.nutrition;
  }

  setNutritionProvider(provider: NutritionProvider | null): void {
    if (this.nutrition === provider) return;
    this.nutrition = provider;
    this.managers = null;
  }

  get goalsProvider(): GoalsProvider | null {
    return this.goals;
  }

  setGoalsProvider(provider: GoalsProvider | null): void {
    if (this.goals === provider) return;
    this.goals = provider;
    this.managers = null;
  }

  get habitsProvider(): HabitsProvider | null {
    return this.habits;
  }

  setHabitsProvider(provider: HabitsProvider | null): void {
    if (this.habits === provider) return;
    this.habits = provider;
    this.managers = null;
  }

  get mentorProvider(): MentorProvider | null {
    return this.mentor;
  }

  setMentorProvider(provider: MentorProvider | null): void {
    if (this.mentor === provider) return;
    this.mentor = provider;
    this.managers = null;
  }

  get projectsProvider(): ProjectsProvider | null {
    return this.projects;
  }

  setProjectsProvider(provider: ProjectsProvider | null): void {
    if (this.projects === provider) return;
    this.projects = provider;
    this.managers = null;
  }

  get tasksProvider(): TasksProvider | null {
    return this.tasks;
  }

  setTasksProvider(provider: TasksProvider | null): void {
    if (this.tasks === provider) return;
    this.tasks = provider;
    this.managers = null;
  }

  open(vaultPath: string): void {
    this.vault = new VaultManager(vaultPath);
    this.service = new NotesService(this.vault);
    this.root = path.resolve(this.vault.vaultRoot);
    this.managers = null;
    this.onVaultOpened?.(this.root);
  }

  mgrs(): Managers {
    let m = this.managers;
    if (m === null || m.root !== this.root) {
      m = this.managers = new Managers(this.root, {
        exercise: this.exercise?.open(this.root),
        finance: this.finance?.open(this.root),
        goals: this.goals,
        habits: this.habits?.open(this.root),
        mentor: this.mentor?.calendar(this.root),
        nutrition: this.nutrition?.open(this.root),
        projects: this.projects?.open(this.root),
        tasks: this.tasks?.open(this.root),
      });
      // El cumplimiento de las submetas con `topic_links` sale del progreso de estudio:
      // se inyecta aquí para que calendario/home lo deriven sin pasar antes por Metas.
      if (m.goalsIntegration) {
        m.goalsIntegration.topicLookup = topicLookupFor(this);
        m.goalsIntegration.practiceLookup = practiceLookupFor(this);
      }
      return m;
    }
    return m.fresh();
  }

  rel(p: string): string {
    return path.relative(this.root, path.resolve(p)).split(path.sep).join("/");
  }

  /** Vault-relative string -> absolute path inside the vault, or ApiError. */
  resolve(rel: unknown, opts: ResolveOpts = {}): string {
    const mustExist = opts.mustExist ?? true;
    const allowRoot = opts.allowRoot ?? false;
    if (typeof rel !== "string") throw new ApiError("Ruta inválida.");
    const r = rel.trim().replace(/\\/g, "/");
    if (r.includes("\x00")) throw new ApiError("Ruta inválida.");
    if (r === "" || r === ".") {
      if (allowRoot) return this.root;
      throw new ApiError("Ruta vacía.");
    }
    if (r.startsWith("/") || (r.length > 1 && r[1] === ":")) {
      throw new ApiError("Solo se aceptan rutas dentro del vault.");
    }
    const parts = r.split("/").filter((p) => p !== "" && p !== ".");
    if (parts.some((p) => p === "..")) {
      throw new ApiError("Solo se aceptan rutas dentro del vault.");
    }
    if (parts.some((p) => p.startsWith("."))) {
      throw new ApiError("Esa carpeta es interna de NoteVault.");
    }
    const abs = path.resolve(this.root, ...parts);
    if (abs !== this.root && !isInside(this.root, abs)) {
      throw new ApiError("Solo se aceptan rutas dentro del vault.");
    }
    // The checks above are textual: a link inside the vault could still lead out of it.
    if (!realPathInside(this.root, abs)) {
      throw new ApiError("Solo se aceptan rutas dentro del vault.");
    }
    if (mustExist && !fs.existsSync(abs)) {
      throw new ApiError(`No existe: ${rel}`);
    }
    return abs;
  }

  entry(item: {
    path: string;
    type: string;
    name: string;
    kind?: string | null;
  }): Record<string, unknown> {
    const p = item.path;
    const out: Record<string, unknown> = {
      type: item.type,
      name: item.name,
      path: this.rel(p),
    };
    if (item.type === "folder") {
      out.has_children = this.service.hasChildren(p);
    } else {
      out.kind = item.kind || kindFor(p);
    }
    return out;
  }
}

function isInside(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

/**
 * Does `abs` stay inside `root` once every symbolic link on the way is followed? The deepest part that exists
 * is resolved (a path to be created has none of its own yet); a link that cannot be resolved counts as outside.
 */
function realPathInside(root: string, abs: string): boolean {
  try {
    let probe = abs;
    for (;;) {
      try {
        fs.lstatSync(probe);
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") return false;
        const parent = path.dirname(probe);
        if (parent === probe) return false;
        probe = parent;
      }
    }
    const realRoot = fs.realpathSync(root);
    const real = fs.realpathSync(probe);
    return real === realRoot || isInside(realRoot, real);
  } catch {
    return false;
  }
}
