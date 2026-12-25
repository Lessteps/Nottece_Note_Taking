// Ported from notevault_app/config.py
//
// Manages vault paths, UI settings and recent vaults. Settings live in
// ~/.notevault/settings.json (app data, never inside a vault). Paths are
// returned as absolute strings (the TS core works with string paths).

import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { writeText } from "../core/store.js";
import type { ChatPermission } from "../lib/chatActions.js";
import type { SearchEngine } from "../core/webStore.js";

// NV_E2E_HOME redirige el home solo en tests E2E Playwright (aisla
// ~/.notevault y ~/NoteVault sin tocar USERPROFILE/APPDATA, que
// Playwright/Chromium necesitan intactos).
const HOMEDIR = process.env.NV_E2E_HOME || os.homedir();
export const APP_DATA_DIR = path.join(HOMEDIR, ".notevault");
export const SETTINGS_FILE = path.join(APP_DATA_DIR, "settings.json");
export const DEFAULT_VAULT = path.join(HOMEDIR, "NoteVault");

export type RenderingMode = "auto" | "hardware" | "software";
export type AngleBackend = "default" | "d3d11" | "d3d11on12" | "gl" | "d3d9" | "vulkan";

export interface Rendering {
  mode: RenderingMode;
  angle: AngleBackend;
  liteEffects: boolean;
  reduceMotion: boolean;
}

export const DEFAULT_RENDERING: Rendering = {
  mode: "auto",
  angle: "default",
  liteEffects: false,
  reduceMotion: false,
};

try {
  fs.mkdirSync(APP_DATA_DIR, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") fs.chmodSync(APP_DATA_DIR, 0o700);
} catch {
  /* best effort */
}

let customSettingsFile: string | null = null;
export function _setSettingsFileForTest(p: string | null): void {
  customSettingsFile = p;
}

function getSettingsPath(): string {
  return customSettingsFile ?? SETTINGS_FILE;
}

type Settings = Record<string, any>;

/** `template` is the name of a file of the templates folder; "" is the plain note. */
export interface NoteFolders { daily?: string; templates?: string; template?: string }

interface SafeStorage {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(buf: Buffer): string;
}

let safeStorageOverride: SafeStorage | null | undefined;

/** Tests only: stand in for Electron's safeStorage (`undefined` restores the real one). */
export function _setSafeStorageForTest(ss: SafeStorage | null | undefined): void {
  safeStorageOverride = ss;
}

function getSafeStorage(): SafeStorage | null {
  if (safeStorageOverride !== undefined) return safeStorageOverride;
  try {
    const electron = require("electron") as {
      safeStorage?: {
        isEncryptionAvailable(): boolean;
        encryptString(plain: string): Buffer;
        decryptString(buf: Buffer): string;
      };
    };
    const ss = electron?.safeStorage;
    return ss && ss.isEncryptionAvailable() ? ss : null;
  } catch {
    return null;
  }
}

function read(): Settings {
  try {
    const target = getSettingsPath();
    if (fs.existsSync(target)) {
      return JSON.parse(fs.readFileSync(target, "utf-8"));
    }
  } catch {
    /* fall through */
  }
  return {};
}

/** True when the file exists but does not hold a JSON object (truncated by a crash, or edited by hand). */
function unreadable(target: string): boolean {
  if (!fs.existsSync(target)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(target, "utf-8"));
    return parsed === null || typeof parsed !== "object" || Array.isArray(parsed);
  } catch {
    return true;
  }
}

function write(data: Settings): void {
  try {
    const target = getSettingsPath();
    // `data` was built from `{}` because the file could not be read: keep the old file for recovery
    // instead of replacing every setting (vaults, AI config, hotkeys) with the one being changed.
    if (unreadable(target)) {
      const backup = `${target}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      fs.renameSync(target, backup);
      console.error(`Settings file could not be read; kept it as ${backup}`);
    }
    writeText(target, JSON.stringify(data, null, 2));
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(target, 0o600);
      } catch {
        /* best effort */
      }
    }
  } catch (e) {
    console.error(`Error saving settings: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function exists(p: string): boolean {
  return fs.existsSync(p);
}

export interface AiProfile {
  base_url: string;
  model: string;
}

function plainObject(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** The key goes to disk encrypted whenever the system offers it. */
function sealKey(cfg: object): Record<string, unknown> {
  const next = { ...cfg } as Record<string, unknown>;
  delete next.api_key_enc;
  const ss = getSafeStorage();
  if (ss && typeof next.api_key === "string" && next.api_key) {
    try {
      next.api_key_enc = ss.encryptString(next.api_key).toString("base64");
      delete next.api_key;
    } catch {
      /* fallback to plaintext when keyring fails */
    }
  }
  return next;
}

export const AppConfig = {
  /** A name for this device made up once: it tells its files apart from those of others, and says nothing about it. */
  device_id(): string {
    const s = read();
    if (typeof s.device === "string" && /^d[0-9a-f]{8}$/.test(s.device)) return s.device;
    s.device = `d${randomBytes(4).toString("hex")}`;
    write(s);
    return s.device;
  },

  // ── Theme ────────────────────────────────────────────────────────────────
  get_theme(): string {
    return read().theme ?? "dark";
  },
  set_theme(theme: string): void {
    const s = read();
    s.theme = theme === "light" ? "light" : "dark";
    write(s);
  },

  // ── Mentor Testing Mode (Zero-Persistence Sandbox) ───────────────────────
  get_mentor_testing_mode(): boolean {
    return read().mentorTestingMode === true;
  },
  set_mentor_testing_mode(enabled: boolean): boolean {
    const s = read();
    s.mentorTestingMode = Boolean(enabled);
    write(s);
    return s.mentorTestingMode;
  },

  // ── Rendering & Performance ────────────────────────────────────────────────
  get_rendering(): Rendering {
    const raw = read().rendering ?? {};
    return {
      mode: ["auto", "hardware", "software"].includes(raw.mode) ? raw.mode : DEFAULT_RENDERING.mode,
      angle: ["default", "d3d11", "d3d11on12", "gl", "d3d9", "vulkan"].includes(raw.angle)
        ? raw.angle
        : DEFAULT_RENDERING.angle,
      liteEffects: typeof raw.liteEffects === "boolean" ? raw.liteEffects : DEFAULT_RENDERING.liteEffects,
      reduceMotion: typeof raw.reduceMotion === "boolean" ? raw.reduceMotion : DEFAULT_RENDERING.reduceMotion,
    };
  },
  set_rendering(patch: Partial<Rendering>): Rendering {
    const s = read();
    const current = AppConfig.get_rendering();
    const next: Rendering = {
      mode:
        patch.mode !== undefined && ["auto", "hardware", "software"].includes(patch.mode)
          ? patch.mode
          : current.mode,
      angle:
        patch.angle !== undefined && ["default", "d3d11", "d3d11on12", "gl", "d3d9", "vulkan"].includes(patch.angle)
          ? patch.angle
          : current.angle,
      liteEffects: patch.liteEffects !== undefined ? Boolean(patch.liteEffects) : current.liteEffects,
      reduceMotion: patch.reduceMotion !== undefined ? Boolean(patch.reduceMotion) : current.reduceMotion,
    };
    s.rendering = next;
    write(s);
    return next;
  },

  // ── Active vault ───────────────────────────────────────────────────────────
  get_active_vault(): string {
    const p = read().active_vault;
    if (p && isDir(String(p))) return String(p);
    fs.mkdirSync(DEFAULT_VAULT, { recursive: true });
    return DEFAULT_VAULT;
  },
  set_active_vault(vaultPath: string): void {
    const s = read();
    s.active_vault = vaultPath;
    const recent: string[] = Array.isArray(s.recent_vaults) ? s.recent_vaults : [];
    const idx = recent.indexOf(vaultPath);
    if (idx !== -1) recent.splice(idx, 1);
    recent.unshift(vaultPath);
    s.recent_vaults = recent.slice(0, 10);
    write(s);
  },
  get_recent_vaults(): string[] {
    const out: string[] = [];
    for (const p of read().recent_vaults ?? []) {
      if (isDir(String(p))) out.push(String(p));
    }
    return out;
  },

  // ── Last open note ─────────────────────────────────────────────────────────
  get_last_note(vault: string): string | null {
    const vs = (read().vaults ?? {})[vault] ?? {};
    const p = vs.last_note;
    if (p && exists(String(p))) return String(p);
    return null;
  },
  set_last_note(vault: string, notePath: string): void {
    const s = read();
    const vaults = (s.vaults ??= {});
    const vs = (vaults[vault] ??= {});
    vs.last_note = notePath;
    write(s);
  },

  get_pinned_tabs(vault: string): string[] {
    const rels: string[] = (read().vaults ?? {})[vault]?.pinned_tabs ?? [];
    const out: string[] = [];
    for (const rel of rels) {
      const candidate = path.join(vault, rel);
      if (exists(candidate)) out.push(candidate);
    }
    return out;
  },
  set_pinned_tabs(vault: string, paths: string[]): void {
    const rels: string[] = [];
    for (const p of paths) {
      const rel = path.relative(vault, p);
      if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
        rels.push(rel.split(path.sep).join("/"));
      }
    }
    const s = read();
    const vaults = (s.vaults ??= {});
    const vs = (vaults[vault] ??= {});
    vs.pinned_tabs = rels;
    write(s);
  },

  get_assistant_visible(): boolean {
    return read().assistant_visible ?? true;
  },
  set_assistant_visible(visible: boolean): void {
    const s = read();
    s.assistant_visible = Boolean(visible);
    write(s);
  },

  // ── AI assistant ───────────────────────────────────────────────────────────
  get_ai_config(): Record<string, unknown> {
    const settings = read();
    const raw = { ...(settings.ai ?? {}) } as Record<string, unknown>;
    // A key saved while secure storage was missing stays in plain text until it is saved again:
    // encrypt it as soon as storage is there.
    const ss = getSafeStorage();
    if (typeof raw.api_key === "string" && raw.api_key && ss) {
      try {
        const { api_key: _plain, ...rest } = raw;
        settings.ai = { ...rest, api_key_enc: ss.encryptString(raw.api_key).toString("base64") };
        write(settings);
        delete raw.api_key_enc;
        return raw;
      } catch {
        /* keyring refused: keep the key as it was */
      }
    }
    if (typeof raw.api_key_enc === "string" && raw.api_key_enc && !raw.api_key) {
      if (ss) {
        try {
          raw.api_key = ss.decryptString(Buffer.from(raw.api_key_enc, "base64"));
        } catch {
          raw.api_key = "";
        }
      }
    }
    delete raw.api_key_enc;
    return raw;
  },
  set_ai_config(cfg: Record<string, unknown>): void {
    const s = read();
    s.ai = sealKey(cfg);
    write(s);
  },

  /** What was last used with each provider. */
  get_ai_profiles(): Record<string, AiProfile> {
    const out: Record<string, AiProfile> = {};
    const text = (v: unknown): string => (typeof v === "string" ? v : "");
    for (const [provider, raw] of Object.entries(plainObject(read().ai_profiles))) {
      if (!raw || typeof raw !== "object") continue;
      const p = raw as Record<string, unknown>;
      out[provider] = { base_url: text(p.base_url), model: text(p.model) };
    }
    return out;
  },
  set_ai_profile(provider: string, profile: AiProfile): void {
    const s = read();
    s.ai_profiles = { ...plainObject(s.ai_profiles), [provider]: { base_url: profile.base_url, model: profile.model } };
    write(s);
  },

  /**
   * Keys are kept by provider AND address: one provider can be a server here and another outside, each with its own.
   * A key that cannot be read now (keyring locked) answers "" and stays saved: only `delete_ai_key` removes one.
   */
  get_ai_key(provider: string, origin: string): string {
    const raw = plainObject(plainObject(read().ai_keys)[`${provider} ${origin}`]);
    if (typeof raw.api_key === "string" && raw.api_key) {
      // Saved while secure storage was missing: encrypt it as soon as it is there.
      if (getSafeStorage()) AppConfig.set_ai_key(provider, origin, raw.api_key);
      return raw.api_key;
    }
    if (typeof raw.api_key_enc !== "string" || !raw.api_key_enc) return "";
    try {
      return getSafeStorage()?.decryptString(Buffer.from(raw.api_key_enc, "base64")) ?? "";
    } catch {
      return "";
    }
  },
  set_ai_key(provider: string, origin: string, key: string): void {
    const s = read();
    s.ai_keys = { ...plainObject(s.ai_keys), [`${provider} ${origin}`]: sealKey({ api_key: key }) };
    write(s);
  },
  delete_ai_key(provider: string, origin: string): void {
    const s = read();
    const keys = { ...plainObject(s.ai_keys) };
    delete keys[`${provider} ${origin}`];
    s.ai_keys = keys;
    write(s);
  },

  /** Which modules the chat may see and change. What is missing has not been decided. */
  get_chat_access(): Record<string, ChatPermission> {
    return Object.fromEntries(Object.entries(plainObject(read().chat_access)).filter((e): e is [string, ChatPermission] => typeof e[1] === "boolean" || e[1] === "see"));
  },
  set_chat_access(access: Record<string, ChatPermission>): void {
    const s = read();
    s.chat_access = access;
    write(s);
  },
  /** May the chat ask to browse a whole task alone? Without it, each page has its own card. */
  get_browse_alone(): boolean {
    return read().chat_browse_alone !== false;
  },
  set_browse_alone(may: boolean): void {
    const s = read();
    s.chat_browse_alone = may;
    write(s);
  },
  get_search_engine(): SearchEngine {
    return read().search_engine === "duckduckgo" ? "duckduckgo" : "google";
  },
  set_search_engine(engine: SearchEngine): void {
    const s = read();
    s.search_engine = engine;
    write(s);
  },
  /** The voice model of the dictation. */
  get_dictation_voice(): string {
    const { dictation_voice: id } = read();
    return typeof id === "string" ? id : "";
  },
  set_dictation_voice(id: string): void {
    const s = read();
    s.dictation_voice = id;
    write(s);
  },
  /** What the chat's cards did on this computer, so they can be undone. */
  get_chat_actions_file(): string {
    return path.join(APP_DATA_DIR, "chat_actions.json");
  },

  /** Chat history lives beside the settings, never inside a vault: the vault is
   * synced between devices and a tutoring conversation is private to this one. */
  get_conversations_dir(): string {
    return path.join(APP_DATA_DIR, "conversations");
  },

  /** Conversaciones del Coach de Ejercicio, totalmente aisladas de las de Notas. */
  get_exercise_coach_conversations_dir(): string {
    return path.join(APP_DATA_DIR, "exercise_coach_conversations");
  },

  /** Conversaciones del Coach de Finanzas, totalmente aisladas de Notas, Mentor y Ejercicio. */
  get_finance_coach_conversations_dir(): string {
    return path.join(APP_DATA_DIR, "finance_coach_conversations");
  },

  /** Conversaciones del Asesor Nutricional, totalmente aisladas de Notas, Mentor, Ejercicio y Finanzas. */
  get_nutrition_coach_conversations_dir(): string {
    return path.join(APP_DATA_DIR, "nutrition_coach_conversations");
  },

  // ── Window geometry ──────────────────────────────────────────────────────
  get_window_state(): Record<string, unknown> {
    return read().window ?? {};
  },
  set_window_state(state: Record<string, unknown>): void {
    const s = read();
    s.window = state;
    write(s);
  },

  // ── Calendar filters ───────────────────────────────────────────────────────
  get_calendar_filters(): Record<string, boolean> {
    const defaults: Record<string, boolean> = {
      routine: true,
      event: true,
      habit: true,
      exercise: true,
      task: true,
      project: true,
      issue: true,
      goal_item: true,
      saving: true,
    };
    return { ...defaults, ...(read().calendar_filters ?? {}) };
  },
  set_calendar_filters(filters: Record<string, boolean>): void {
    const s = read();
    s.calendar_filters = filters;
    write(s);
  },

  // ── Folders of the notes ───────────────────────────────────────────────────
  /** What the user chose for this vault, relative to it. */
  get_note_folders(vault: string): NoteFolders {
    return (read().vaults ?? {})[vault]?.note_folders ?? {};
  },
  set_note_folders(vault: string, folders: NoteFolders): void {
    const s = read();
    const vaults = (s.vaults ??= {});
    (vaults[vault] ??= {}).note_folders = folders;
    write(s);
  },

  // ── Templates ──────────────────────────────────────────────────────────────
  get_templates_dir(vaultRoot: string): string {
    const { templates } = AppConfig.get_note_folders(vaultRoot);
    if (templates) return path.join(vaultRoot, templates);
    const stored = read().templates_dir;
    if (stored && path.isAbsolute(String(stored))) return String(stored);
    return path.join(vaultRoot, "Plantillas");
  },
  set_templates_dir(p: string): void {
    const s = read();
    s.templates_dir = p;
    write(s);
  },

  // ── Daily Notes ──────────────────────────────────────────────────────────
  get_daily_notes_dir(vaultRoot: string): string {
    const { daily } = AppConfig.get_note_folders(vaultRoot);
    if (daily) return path.join(vaultRoot, daily);
    const stored = read().daily_notes_dir;
    if (stored && path.isAbsolute(String(stored))) return String(stored);
    return path.join(vaultRoot, "Diario");
  },
  set_daily_notes_dir(p: string): void {
    const s = read();
    s.daily_notes_dir = p;
    write(s);
  },
  get_daily_notes_template(vaultRoot: string): string | null {
    const { template } = AppConfig.get_note_folders(vaultRoot);
    if (template !== undefined) return template ? path.join(AppConfig.get_templates_dir(vaultRoot), template) : null;
    const stored = read().daily_notes_template;
    return stored ? String(stored) : null;
  },
  set_daily_notes_template(p: string | null): void {
    const s = read();
    if (p) s.daily_notes_template = p;
    else delete s.daily_notes_template;
    write(s);
  },

  // ── Hotkeys ────────────────────────────────────────────────────────────────
  get_hotkeys(): Record<string, string> {
    return read().hotkeys ?? {};
  },
  set_hotkey(commandId: string, keySequence: string): void {
    const s = read();
    const hotkeys = (s.hotkeys ??= {});
    if (keySequence) hotkeys[commandId] = keySequence;
    else delete hotkeys[commandId];
    write(s);
  },
  clear_hotkey(commandId: string): void {
    AppConfig.set_hotkey(commandId, "");
  },

  // ── Machine-local trusted paths (never stored inside syncable vaults) ─────
  // Each entry is bound to the vault that trusted it: a vault synced from someone else must not
  // reach a folder you picked for another vault.
  get_trusted_folders(vault: string): string[] {
    return trustedFor("trusted_folders", vault);
  },
  add_trusted_folder(p: string, vault: string): void {
    addTrusted("trusted_folders", p, vault);
  },
  is_trusted_folder(p: string, vault: string): boolean {
    return isTrusted("trusted_folders", p, vault);
  },

  get_trusted_files(vault: string): string[] {
    return trustedFor("trusted_files", vault);
  },
  add_trusted_file(p: string, vault: string): void {
    addTrusted("trusted_files", p, vault);
  },
  is_trusted_file(p: string, vault: string): boolean {
    return isTrusted("trusted_files", p, vault);
  },
};

type TrustKey = "trusted_folders" | "trusted_files";
interface TrustEntry { path: string; vault: string }

const samePath = (a: string, b: string): boolean =>
  process.platform === "win32" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);

/**
 * The entries of `key`, each with its vault. Plain paths saved before trust was bound to a vault
 * are bound to the vault active now, and that binding is written back so it does not follow
 * later vault switches; without an active vault they are dropped.
 */
function trustEntries(key: TrustKey): TrustEntry[] {
  const s = read();
  const raw: unknown[] = Array.isArray(s[key]) ? s[key] : [];
  const active = typeof s.active_vault === "string" && s.active_vault ? path.resolve(s.active_vault) : "";
  let migrated = false;
  const out: TrustEntry[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      migrated = true;
      if (item && active) out.push({ path: path.resolve(item), vault: active });
    } else if (item && typeof item === "object") {
      const { path: p, vault } = item as Record<string, unknown>;
      if (typeof p === "string" && p && typeof vault === "string" && vault) out.push({ path: p, vault });
    }
  }
  if (migrated) {
    s[key] = out;
    write(s);
  }
  return out;
}

function trustedFor(key: TrustKey, vault: string): string[] {
  return trustEntries(key).filter((e) => samePath(e.vault, vault)).map((e) => e.path);
}

function isTrusted(key: TrustKey, p: string, vault: string): boolean {
  if (!p || !vault) return false;
  return trustedFor(key, vault).some((x) => samePath(x, p));
}

function addTrusted(key: TrustKey, p: string, vault: string): void {
  if (!p || !vault) return;
  const entries = trustEntries(key);
  if (entries.some((e) => samePath(e.path, p) && samePath(e.vault, vault))) return;
  const s = read();
  s[key] = [...entries, { path: path.resolve(p), vault: path.resolve(vault) }];
  write(s);
}
