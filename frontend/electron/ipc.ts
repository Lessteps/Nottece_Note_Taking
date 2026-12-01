import { BrowserWindow, ipcMain } from "electron";
import { getRegistry, lookupMethod } from "../src/api/registry";
import { browserManager, type BrowserBounds } from "./browserManager";
import { appIndexFileUrl, openSecondaryWindow } from "./windowFactory";
import { isIpcAllowed } from "./urlPolicy";
import { cancelCapture, commitCapture, isCaptureOverlay, startCapture, type CaptureCommit } from "./screenCapture";

/** The window that sent the call: its own title-bar buttons act on itself, never on whichever window has focus. */
function senderWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender);
}

export function registerIpc(): void {
  ipcMain.handle("nv", async (e, method: string, args: unknown[]) => {
    const allowed = isIpcAllowed(
      {
        frameUrl: e.senderFrame?.url ?? "",
        isTopFrame: !!e.senderFrame && e.senderFrame === e.sender.mainFrame,
        isOverlay: isCaptureOverlay(e.sender),
        method: String(method),
      },
      { devUrl: process.env.VITE_DEV_SERVER_URL, indexFileUrl: appIndexFileUrl() },
    );
    if (!allowed) throw new Error("Llamada IPC no autorizada.");
    const appWindow = () => senderWindow(e.sender);
    switch (method) {
      case "window_minimize":
        appWindow()?.minimize();
        return { maximized: appWindow()?.isMaximized() ?? false };
      case "window_toggle_maximize": {
        const win = appWindow();
        if (!win) return { maximized: false };
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
        return { maximized: win.isMaximized() };
      }
      case "window_close":
        appWindow()?.close();
        return { ok: true };
      case "window_open_new":
        return openSecondaryWindow(String(args[0] ?? ""));
      case "window_state":
        return { maximized: appWindow()?.isMaximized() ?? false };
      case "capture_start":
        return await startCapture(e.sender, String(args[0] ?? ""));
      case "capture_commit":
        return await commitCapture(args[0] as CaptureCommit);
      case "capture_cancel":
        return cancelCapture();
      case "browser_attach":
        return browserManager.attach(args[0] as BrowserBounds, args[1] as string | undefined);
      case "browser_detach":
        browserManager.detach();
        return { ok: true };
      case "browser_set_bounds":
        browserManager.setBounds(args[0] as BrowserBounds);
        return { ok: true };
      case "browser_navigate":
        return await browserManager.navigate(String(args[0] || ""));
      case "browser_action":
        return browserManager.action(args[0] as "back" | "forward" | "reload" | "stop");
      case "browser_state":
        return browserManager.getState();
      case "browser_destroy":
        browserManager.destroy();
        return { ok: true };
    }

    const fn = lookupMethod(getRegistry(), method);
    if (!fn) throw new Error(`Método desconocido: ${method}`);
    return await fn(...(args ?? []));
  });
}
