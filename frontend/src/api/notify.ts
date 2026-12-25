// Ported from notevault_app/webapp/notify.py
//
// Desktop notifications. The Python version shelled out to PowerShell /
// osascript / notify-send to stay Qt-free; in Electron the main process has a
// native Notification API, so we use that. electron is imported lazily so this
// module can be loaded (and unit-tested) outside an Electron runtime.

function clean(text: string, limit: number): string {
  return String(text || "")
    .split(/\s+/)
    .filter((s) => s)
    .join(" ")
    .slice(0, limit);
}

interface AppWindow {
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
  webContents: { send(channel: string, module: string): void };
}

/** The ones on screen: without a reference they may be collected, and then a click does nothing. */
const shown = new Set<unknown>();

/** Show a notification; false when there is no way to (no Electron runtime,
 * or the OS reports notifications are unsupported). Clicking it opens `module`. */
export function notify(title: string, body: string, module: string): boolean {
  const t = clean(title, 120) || "NoteVault";
  const b = clean(body, 400);
  try {
    const electron = require("electron") as {
      Notification?: {
        isSupported(): boolean;
        new (opts: { title: string; body: string }): { show(): void; on(event: "click" | "close", run: () => void): void };
      };
      BrowserWindow: { getAllWindows(): AppWindow[] };
    };
    const N = electron?.Notification;
    if (!N || !N.isSupported()) return false;
    const note = new N({ title: t, body: b });
    shown.add(note);
    note.on("close", () => shown.delete(note));
    note.on("click", () => {
      shown.delete(note);
      const win = electron.BrowserWindow.getAllWindows()[0];
      if (!win) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      win.webContents.send("nv-open-module", module);
    });
    note.show();
    return true;
  } catch {
    return false;
  }
}
