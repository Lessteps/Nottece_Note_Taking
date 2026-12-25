// Ported from the app-level methods of notevault_app/webapp/api.py
// (app_info, stats, set_theme, open_external, set_unsaved, close_window).

import fs from "node:fs";
import { ApiError } from "../../core/errors.js";
import { AppConfig, type Rendering } from "../appConfig.js";
import { API_VERSION, type AppState } from "../appState.js";
import { readGpuStatus, type GpuStatusResult } from "../gpuStatus.js";

/** Open a link in the OS browser via Electron shell (lazy so this module can
 * be unit-tested outside an Electron runtime). Returns false if unavailable. */
function openInShell(url: string): boolean {
  try {
    const electron = require("electron") as { shell?: { openExternal(u: string): Promise<void> } };
    if (!electron?.shell) return false;
    void electron.shell.openExternal(url);
    return true;
  } catch {
    return false;
  }
}

/** Show a file in the OS file manager (selected) or open a folder. Lazy `electron` for the same reason as above. */
function revealInShell(abs: string, isDir: boolean): boolean {
  try {
    const electron = require("electron") as { shell?: { showItemInFolder(p: string): void; openPath(p: string): Promise<string> } };
    if (!electron?.shell) return false;
    if (isDir) void electron.shell.openPath(abs);
    else electron.shell.showItemInFolder(abs);
    return true;
  } catch {
    return false;
  }
}

export function appApi(app: AppState) {
  return {
    app_info(): Record<string, unknown> {
      return {
        api_version: API_VERSION,
        vault_name: app.vault.vaultRoot.split(/[\\/]/).filter(Boolean).pop() ?? "",
        vault_path: app.root,
        vault_migration_conflicts: app.vault.migrationConflicts,
        exercise_available: app.exerciseProvider !== null,
        finance_available: app.financeProvider !== null,
        nutrition_available: app.nutritionProvider !== null,
        goals_available: app.goalsProvider !== null,
        habits_available: app.habitsProvider !== null,
        mentor_available: app.mentorProvider !== null,
        projects_available: app.projectsProvider !== null,
        tasks_available: app.tasksProvider !== null,
        notes_available: app.notesProvider !== null,
        player_available: app.playerProvider !== null,
        web_available: app.webProvider !== null,
        dictation_available: app.dictation,
        theme: AppConfig.get_theme(),
        rendering: AppConfig.get_rendering(),
        mentor_testing_mode: AppConfig.get_mentor_testing_mode(),
        sandbox: !!process.env.NV_E2E_HOME && !process.env.NV_E2E_SUPPORT,
      };
    },

    get_rendering(): Rendering {
      return AppConfig.get_rendering();
    },

    set_rendering(patch: Partial<Rendering>): Rendering {
      if (!patch || typeof patch !== "object") {
        return AppConfig.get_rendering();
      }
      return AppConfig.set_rendering(patch);
    },

    async gpu_status(): Promise<GpuStatusResult> {
      return await readGpuStatus();
    },

    relaunch_app(): Record<string, unknown> {
      try {
        const electron = require("electron") as {
          app?: {
            releaseSingleInstanceLock?: () => void;
            relaunch(): void;
            quit?: () => void;
            exit(code?: number): void;
          };
        };
        if (electron?.app) {
          electron.app.releaseSingleInstanceLock?.();
          electron.app.relaunch();
          if (electron.app.quit) electron.app.quit();
          else electron.app.exit(0);
        }
      } catch {
        /* best effort */
      }
      return { ok: true };
    },

    stats(): Record<string, unknown> {
      return { notes: app.vault.stats().notes ?? 0 };
    },

    set_theme(theme: string): Record<string, unknown> {
      AppConfig.set_theme(theme === "light" ? "light" : "dark");
      return { theme: AppConfig.get_theme() };
    },

    get_mentor_testing_mode(): { enabled: boolean } {
      return { enabled: AppConfig.get_mentor_testing_mode() };
    },

    set_mentor_testing_mode(enabled: boolean): { enabled: boolean } {
      return { enabled: AppConfig.set_mentor_testing_mode(Boolean(enabled)) };
    },

    open_external(url: string): Record<string, unknown> {
      const u = (url || "").trim();
      let scheme = "";
      let hasHost = false;
      try {
        const parsed = new URL(u);
        scheme = parsed.protocol.replace(/:$/, "").toLowerCase();
        hasHost = !!parsed.host;
      } catch {
        const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(u);
        scheme = m ? m[1]!.toLowerCase() : "";
      }
      if (
        !["http", "https", "mailto"].includes(scheme) ||
        (scheme !== "mailto" && !hasHost)
      ) {
        throw new ApiError("Solo se abren enlaces http(s) o mailto.");
      }
      openInShell(u);
      return { ok: true };
    },

    /** `rel` is a vault-relative path ("" = the vault root). A folder is opened; a file is shown selected in its folder. */
    reveal_path(rel: string): Record<string, unknown> {
      const cleaned = String(rel || "").replace(/^[\\/]+/, "");
      let abs: string;
      try {
        abs = app.resolve(cleaned, { allowRoot: true });
      } catch (err) {
        if (err instanceof ApiError && /dentro del vault/i.test(err.message)) {
          throw new ApiError("Esa ruta está fuera de la bóveda.");
        }
        if (err instanceof ApiError && /^No existe:/i.test(err.message)) {
          throw new ApiError("Esa ruta no existe.");
        }
        throw err;
      }
      const isDir = fs.statSync(abs).isDirectory();
      revealInShell(abs, isDir);
      return { ok: true, folder: isDir };
    },

    set_unsaved(count: number): Record<string, unknown> {
      app.unsaved = Math.max(0, Math.trunc(Number(count) || 0));
      return { ok: true };
    },

    close_window(): Record<string, unknown> {
      app.closeOk = true;
      return { ok: true };
    },
  };
}
