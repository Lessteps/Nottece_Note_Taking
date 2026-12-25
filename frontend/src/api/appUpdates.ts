// Updating the app itself: when it looks for a new version, and what has to happen before installing it.
// The download and its SHA-512 check are electron-updater's job; electron/appUpdater.ts connects the two.

import type { AppUpdateCheck, AppUpdateState } from "../lib/appUpdate.js";

const FIRST_CHECK = 15_000;
const CHECK_EVERY = 6 * 3_600_000;

/** What is used of electron-updater. */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
  on(event: "update-available" | "update-downloaded", listener: (info: { version: string }) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
}

/**
 * - `auto`: it downloads and installs by itself, at the latest when the app closes.
 * - `ask`: the same, but installing needs the user's password (.deb), so it waits for them.
 * - `manual`: it cannot replace itself (portable): it only says there is a new version.
 * - `none`: this copy is not updated from here (built from source, macOS).
 */
export type UpdateMode = "auto" | "ask" | "manual" | "none";

export function updateMode({ packaged, platform, env, packageType }: {
  packaged: boolean; platform: string; env: Record<string, string | undefined>; packageType: string;
}): UpdateMode {
  if (!packaged) return "none";
  if (platform === "win32") return env.PORTABLE_EXECUTABLE_DIR ? "manual" : "auto";
  if (platform !== "linux") return "none";
  if (packageType === "deb") return "ask";
  return env.APPIMAGE ? "auto" : "none";
}

export function createAppUpdates({ updater, mode, mayQuit, releaseLock, takeLock, onChange }: {
  updater: Updater;
  mode: Exclude<UpdateMode, "none">;
  /** Saves what is pending in every window, or asks. False: the user keeps editing. */
  mayQuit: () => Promise<boolean>;
  /** The new version opens before this one is gone: it must be able to take the single-instance lock. */
  releaseLock: () => void;
  /** The app stays open after all. */
  takeLock: () => void;
  onChange: (state: AppUpdateState) => void;
}) {
  let current: AppUpdateState = { status: "none" };
  let installing = false;
  let started = false;
  const set = (next: AppUpdateState) => {
    current = next;
    onChange(next);
  };

  updater.autoDownload = mode !== "manual";
  updater.autoInstallOnAppQuit = mode === "auto";
  if (mode === "manual") updater.on("update-available", ({ version }) => set({ status: "manual", version }));
  updater.on("update-downloaded", ({ version }) => set({ status: "ready", version, needsPassword: mode === "ask" }));
  updater.on("error", (error) => {
    console.warn("app update:", error.message);
    if (!started) return; // looking for it or downloading it: the next round tries again
    started = false;
    takeLock();
    if (current.status === "ready") set({ status: "manual", version: current.version });
  });

  const check = async (): Promise<void> => {
    // A failure also arrives as an "error" event, which logs it.
    if (current.status === "none") await updater.checkForUpdates().catch(() => undefined);
    setTimeout(() => void check(), CHECK_EVERY).unref?.();
  };

  return {
    state: () => current,
    /** The user asks. When there is one, it is announced as always: once downloaded, or right away if this copy cannot install it. */
    checkNow: async (): Promise<AppUpdateCheck> => {
      if (current.status !== "none") return "available";
      const result = await updater.checkForUpdates().catch(() => null) as { isUpdateAvailable?: boolean } | null;
      if (!result) return "failed";
      return result.isUpdateAvailable ? "available" : "latest";
    },
    start: () => { setTimeout(() => void check(), FIRST_CHECK).unref?.(); },
    /**
     * True while the app closes for an installer that does not wait for it: the windows were already saved and must not
     * ask again. The .deb is already installed by then, and they save once more what was typed during the password dialog.
     */
    leaving: () => started && mode === "auto",
    /** Closes the app, installs and opens it again. False when it did not happen. */
    install: async (): Promise<boolean> => {
      if (installing || current.status !== "ready") return false;
      installing = true;
      try {
        // Before starting the installer: on Windows it ends the app without waiting for it.
        if (!(await mayQuit())) return false;
        started = true;
        releaseLock();
        updater.quitAndInstall(true, true);
        return started;
      } finally {
        installing = false;
      }
    },
    /** For a relaunch: the installer would run while the app opens again. */
    skipOnQuit: () => { updater.autoInstallOnAppQuit = false; },
  };
}
