import { app, BrowserWindow, dialog } from "electron";

/** A save slower than this counts as unfinished: the user decides instead of waiting on a frozen window. */
const FLUSH_TIMEOUT_MS = 5000;

/** Runs a script in the window. "gone": it closed or crashed. "stuck": it failed or did not answer in time. */
async function runInWindow(win: BrowserWindow, script: string): Promise<{ value: unknown } | "gone" | "stuck"> {
  const gone = () => win.isDestroyed() || win.webContents.isDestroyed() || win.webContents.isCrashed();
  if (gone()) return "gone";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      win.webContents.executeJavaScript(script, true).then((value: unknown) => ({ value })),
      new Promise<"stuck">((resolve) => { timer = setTimeout(() => resolve("stuck"), FLUSH_TIMEOUT_MS); }),
    ]);
  } catch {
    return gone() ? "gone" : "stuck";
  } finally {
    clearTimeout(timer);
  }
}

/** Saves everything pending in the window. Returns how many edits are still unsaved (-1: it could not tell). */
async function flushWindow(win: BrowserWindow): Promise<number> {
  const flushed = await runInWindow(
    win,
    `window.dispatchEvent(new Event("nv:before-relaunch")); window.__nvFlush ? window.__nvFlush() : 0;`,
  );
  if (flushed === "gone") return 0;
  return flushed !== "stuck" && typeof flushed.value === "number" ? flushed.value : -1;
}

/** Reloads a window without its unsaved edits, even when its page is frozen. */
async function reloadDiscarding(win: BrowserWindow): Promise<void> {
  const discarded = await runInWindow(win, "window.__nvDiscard?.(); true;");
  if (win.isDestroyed()) return;
  if (discarded !== "stuck") {
    win.webContents.reload();
    return;
  }
  // A frozen page cannot reload itself: end its process, and load again once it is gone.
  win.webContents.once("render-process-gone", () => {
    setImmediate(() => { if (!win.isDestroyed()) win.webContents.reload(); });
  });
  win.webContents.forcefullyCrashRenderer();
}

/** Saves what is pending and, if something could not be saved, asks. True when the window may go away. */
export async function mayDiscard(win: BrowserWindow): Promise<boolean> {
  const unsaved = await flushWindow(win);
  if (unsaved === 0 || win.isDestroyed()) return true;
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    title: "Cambios sin guardar",
    message: "Hay cambios que no se pudieron guardar.",
    detail: "Puede haber una nota en conflicto con la versión del disco. Si cierras ahora, esos cambios se pierden.",
    buttons: ["Seguir editando", "Cerrar sin guardar"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return response === 1;
}

/**
 * Runs a vault switch asked by `sender`. The other windows still show the old vault, and their next save would land in the
 * new one: save them first (or ask), and once switched close the secondary ones and reload the main one.
 */
export async function switchVault<T>(sender: BrowserWindow | null, main: unknown, open: () => T | Promise<T>): Promise<T> {
  const others = BrowserWindow.getAllWindows().filter((w) => w !== sender);
  for (const w of others) {
    if (!(await mayDiscard(w))) throw new Error("Cambio de vault cancelado: hay cambios sin guardar en otra ventana.");
  }
  const result = await open();
  for (const w of others) {
    if (w.isDestroyed()) continue;
    if (w === main) {
      // Not awaited: the window that asked must reload now, before it saves an old note into the new vault.
      void reloadDiscarding(w);
    } else w.destroy();
  }
  return result;
}

let quitting = false;
let closing = () => false;

/** `ready` says when every window was already checked and the app is on its way out: the windows then close at once. */
export function allowClose(ready: () => boolean): void {
  closing = ready;
}

/** Call once: remembers that a close comes from quitting the app, so the quit resumes after the check. */
export function trackQuit(): void {
  app.on("before-quit", () => { quitting = true; });
}

/** The window closes only after its pending edits are saved, or the user accepts losing them. */
export function guardClose(win: BrowserWindow): void {
  let cleared = false;
  let checking = false;
  win.on("close", (event) => {
    if (cleared || closing()) return;
    event.preventDefault();
    if (checking) return;
    checking = true;
    void mayDiscard(win)
      .then((ok) => {
        if (!ok) {
          quitting = false;
          return;
        }
        cleared = true;
        if (quitting) app.quit();
        else if (!win.isDestroyed()) win.close();
      })
      .finally(() => { checking = false; });
  });
}
