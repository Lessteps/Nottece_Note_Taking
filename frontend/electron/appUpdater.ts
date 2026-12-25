import { app, BrowserWindow } from "electron";
import electronUpdater from "electron-updater";
import fs from "node:fs";
import path from "node:path";
import { createAppUpdates, updateMode } from "../src/api/appUpdates";
import type { AppAbout, AppUpdateCheck, AppUpdateState } from "../src/lib/appUpdate";
import { allowClose, mayDiscard } from "./closeGuard";

function packageType(): string {
  try {
    return fs.readFileSync(path.join(process.resourcesPath, "package-type"), "utf8").trim();
  } catch {
    return ""; // only the .deb has it
  }
}

let updates: ReturnType<typeof createAppUpdates> | null = null;

/** Call once the app is ready. It does nothing in a copy that is not updated from here. */
export function startAppUpdates(): void {
  const mode = updateMode({ packaged: app.isPackaged, platform: process.platform, env: process.env, packageType: packageType() });
  if (mode === "none") return;
  // Isolated QA never asks GitHub: it is given a local server, or nothing.
  const testServer = process.env.NV_E2E_HOME ? process.env.NV_E2E_UPDATE_URL : undefined;
  if (process.env.NV_E2E_HOME && !testServer) return;
  const updater = electronUpdater.autoUpdater;
  if (testServer) updater.setFeedURL({ provider: "generic", url: testServer });
  updates = createAppUpdates({
    updater,
    mode,
    mayQuit: async () => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!(await mayDiscard(window))) return false;
      }
      return true;
    },
    releaseLock: () => app.releaseSingleInstanceLock(),
    takeLock: () => { app.requestSingleInstanceLock(); },
    onChange: (state) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send("nv-app-update", state);
      }
    },
  });
  allowClose(() => updates!.leaving());
  updates.start();
}

export const appUpdateState = (): AppUpdateState => updates?.state() ?? { status: "none" };

export const checkAppUpdate = async (): Promise<AppUpdateCheck> => (await updates?.checkNow()) ?? "unsupported";

export const appAbout = (): AppAbout => ({ version: app.getVersion(), updates: updates !== null });

export const installAppUpdate = async (): Promise<boolean> => (await updates?.install()) ?? false;

/** Before relaunching for another reason. */
export const holdAppUpdate = (): void => updates?.skipOnQuit();
