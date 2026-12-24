// Windows other than the main one.
//
// The app state (`src/api/appState`) belongs to whichever window is in front,
// so a second window is just the same renderer pointed at one note: it opens
// that note, follows the vault's file events, and its own title-bar buttons act
// on itself (see `appWindow()` in ipc.ts).

import { BrowserWindow } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installZoom } from "./zoom";
import { hardenWindow } from "./windowGuards";
import { guardClose } from "./closeGuard";

// The main bundle is an ES module, where __dirname is undefined (same trick as
// main.ts).
const here = path.dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.env.VITE_DEV_SERVER_URL;

/** file:// URL of the packaged UI: the only local page allowed to call the IPC. */
export function appIndexFileUrl(): string {
  return pathToFileURL(path.join(here, "../dist/index.html")).href;
}

/** The preload the renderer needs; it is built next to the main bundle. */
export function getPreloadPath(): string {
  const mjs = path.join(here, "preload.mjs");
  return fs.existsSync(mjs) ? mjs : path.join(here, "preload.js");
}

const secondary = new WeakSet<Electron.WebContents>();

/** One of the windows opened below: the app itself, not a web page or a module. */
export const isSecondaryWindow = (contents: Electron.WebContents | null): boolean => contents !== null && secondary.has(contents);

/** A separate window on the same vault, opened at `noteRel` if given. */
export function openSecondaryWindow(noteRel = ""): { ok: boolean } {
  const win = new BrowserWindow({
    width: 1200,
    height: 850,
    backgroundColor: "#191919",
    autoHideMenuBar: true,
    // Like the main window: the app draws its own title bar.
    frame: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  secondary.add(win.webContents);
  win.on("maximize", () => win.webContents.send("nv-window-state", { maximized: true }));
  win.on("unmaximize", () => win.webContents.send("nv-window-state", { maximized: false }));
  installZoom(win);
  hardenWindow(win, DEV_URL, appIndexFileUrl());
  guardClose(win);
  const query = noteRel ? { note: noteRel } : undefined;
  if (DEV_URL) {
    const url = noteRel ? `${DEV_URL}?note=${encodeURIComponent(noteRel)}` : DEV_URL;
    void win.loadURL(url);
  } else {
    void win.loadFile(path.join(here, "../dist/index.html"), query ? { query } : undefined);
  }
  return { ok: true };
}
