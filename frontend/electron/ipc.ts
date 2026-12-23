import { BrowserWindow, ipcMain } from "electron";
import { optionalString, parseBounds, parseBrowserAction, parseCaptureChoice } from "../src/api/ipcGuards";
import { declinedModules, declineModules, modulesWithData, skipWelcome, welcomeSkipped } from "../src/api/moduleSuggestions";
import { getAppState, getRegistry, lookupMethod } from "../src/api/registry";
import { isOfficialModuleId, OFFICIAL_MODULES, type OfficialModuleId } from "../src/lib/moduleCatalog";
import { browserManager } from "./browserManager";
import { appIndexFileUrl, openSecondaryWindow } from "./windowFactory";
import { switchVault } from "./closeGuard";
import { isIpcAllowed } from "./urlPolicy";
import { cancelCapture, commitCapture, isCaptureOverlay, startCapture } from "./screenCapture";
import { appUpdateState, holdAppUpdate, installAppUpdate } from "./appUpdater";
import { officialDeliveries } from "./exerciseDelivery";

/** The window that sent the call: its own title-bar buttons act on itself, never on whichever window has focus. */
function senderWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender);
}

export function registerIpc(): void {
  ipcMain.handle("nv", async (e, method: string, rawArgs: unknown) => {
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
    if (typeof method !== "string") throw new Error("Método inválido.");
    const args: unknown[] = Array.isArray(rawArgs) ? rawArgs : [];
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
        return await commitCapture(parseCaptureChoice(args[0]));
      case "capture_cancel":
        return cancelCapture();
      case "browser_attach":
        return browserManager.attach(parseBounds(args[0]), optionalString(args[1]));
      case "browser_detach":
        browserManager.detach();
        return { ok: true };
      case "browser_set_bounds":
        browserManager.setBounds(parseBounds(args[0]));
        return { ok: true };
      case "browser_navigate":
        return await browserManager.navigate(String(args[0] || ""));
      case "browser_action":
        return browserManager.action(parseBrowserAction(args[0]));
      case "browser_state":
        return browserManager.getState();
      case "browser_destroy":
        browserManager.destroy();
        return { ok: true };
      case "app_update_state":
        return appUpdateState();
      case "app_update_install":
        return { ok: await installAppUpdate() };
      case "relaunch_app":
        holdAppUpdate();
        break;
      case "official_package_status":
      case "official_package_import":
      case "official_package_download":
      case "official_package_cancel":
      case "official_package_uninstall": {
        const [id] = args;
        if (args.length !== 1 || !isOfficialModuleId(id)) throw new Error("Módulo oficial inválido.");
        const delivery = officialDeliveries[id];
        if (method === "official_package_status") return delivery.status();
        if (method === "official_package_cancel") return delivery.cancel();
        if (method === "official_package_download") return delivery.download();
        if (method === "official_package_import") return delivery.change("import", appWindow());
        const next = await delivery.change("uninstall", appWindow());
        declineModules([id]); // removing it is an answer: do not offer it again
        return next;
      }
      case "official_module_notices": {
        const status = (id: OfficialModuleId) => officialDeliveries[id].status()?.status;
        const state = getAppState();
        const declined = declinedModules();
        const ids = OFFICIAL_MODULES.map((m) => m.id);
        const suggested = state ? modulesWithData(state).filter((id) => status(id) === "missing" && !declined.includes(id)) : [];
        return {
          outdated: ids.filter((id) => status(id) === "outdated"),
          suggested,
          // Nothing installed, nothing to recover and never answered: the first time.
          welcome: ids.every((id) => status(id) === "missing") && !suggested.length && !declined.length && !welcomeSkipped(),
        };
      }
      case "official_modules_skip_welcome":
        skipWelcome();
        return { ok: true };
      case "official_modules_decline": {
        const [ids] = args;
        if (!Array.isArray(ids) || !ids.every(isOfficialModuleId)) throw new Error("Módulo oficial inválido.");
        declineModules(ids);
        return { ok: true };
      }
    }

    const fn = lookupMethod(getRegistry(), method);
    if (!fn) throw new Error(`Método desconocido: ${method}`);
    if (method === "vault_open") return await switchVault(appWindow(), getAppState()?.window, () => fn(...args));
    return await fn(...args);
  });
}
