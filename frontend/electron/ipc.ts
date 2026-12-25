import { BrowserWindow, ipcMain } from "electron";
import { optionalString, parseBounds, parseBrowserAction } from "../src/api/ipcGuards";
import { declinedModules, declineModules, skipWelcome, welcomeSkipped } from "../src/api/moduleSuggestions";
import { isSameData, moduleDataSummary, modulesWithData, trashModuleData } from "../src/api/moduleData";
import { deleteTrashed, emptyTrash, readTrash, restoreTrashed } from "../src/api/moduleTrash";
import type { AppState } from "../src/api/appState";
import { getAppState, getRegistry, lookupMethod } from "../src/api/registry";
import { isIncluded, isOfficialModuleId, OFFICIAL_MODULES, type ModuleDataId, type OfficialModuleId } from "../src/lib/moduleCatalog";
import { browserManager } from "./browserManager";
import { appIndexFileUrl, openSecondaryWindow } from "./windowFactory";
import { switchVault } from "./closeGuard";
import { isIpcAllowed } from "../src/core/urlPolicy.js";
import { isCommunityId } from "../src/api/communityCatalog";
import { closeCommunityGuests, community } from "./communityHost";
import { dictationVoices, downloadDictationVoice, prepareDictation, removeDictationVoice, transcribe, useDictationVoice } from "./dictation";
import { zoomPercent } from "../src/core/zoomLevel";
import { appAbout, appUpdateState, checkAppUpdate, holdAppUpdate, installAppUpdate } from "./appUpdater";
import { applyZoomAction, getCurrentZoomLevel } from "./zoom";
import { officialDeliveries } from "./exerciseDelivery";

/** The window that sent the call: its own title-bar buttons act on itself, never on whichever window has focus. */
function senderWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender);
}

/** The open vault, if it is still the one the user was shown. */
function shownVault(vault: unknown): AppState {
  const state = getAppState();
  if (!state || state.root !== vault) throw new Error("La bóveda abierta cambió. Vuelve a intentarlo.");
  return state;
}

function dataSummary(id: ModuleDataId) {
  const state = getAppState();
  return state ? moduleDataSummary(state, id) : null;
}

/** Uninstalls and, if the user accepted it (`shown` has one element), takes the data of the module to the trash. */
async function removeModule(id: ModuleDataId, shown: [unknown] | [], uninstall: () => void | Promise<void>): Promise<{ data?: "trashed" | "failed" }> {
  // Only what the user was shown leaves: not another vault opened meanwhile, nor other folders.
  const unchanged = () => {
    const state = getAppState();
    return !!state && isSameData(state, id, shown[0]);
  };
  if (shown.length && !unchanged()) throw new Error("Los datos del módulo cambiaron. Vuelve a intentarlo.");
  await uninstall();
  if (!shown.length) return {};
  try {
    // After uninstalling: by now nothing of the module can write there.
    if (!unchanged()) throw new Error("the vault or its folders changed");
    trashModuleData(getAppState()!, id);
    return { data: "trashed" };
  } catch (error) {
    console.warn(`module data of ${id} not moved:`, error instanceof Error ? error.message : String(error));
    return { data: "failed" };
  }
}

export function registerIpc(): void {
  ipcMain.handle("nv", async (e, method: string, rawArgs: unknown) => {
    const allowed = isIpcAllowed(
      {
        frameUrl: e.senderFrame?.url ?? "",
        isTopFrame: !!e.senderFrame && e.senderFrame === e.sender.mainFrame,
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
      case "browser_ready":
        return await browserManager.waitFor(String(args[0] || ""));
      case "browser_state":
        return browserManager.getState();
      case "browser_destroy":
        browserManager.destroy();
        return { ok: true };
      case "dictation_prepare":
        return await prepareDictation();
      case "dictation_transcribe":
        return await transcribe(args[0]);
      case "dictation_voices":
        return dictationVoices();
      case "dictation_voice_download":
        return await downloadDictationVoice(args[0]);
      case "dictation_voice_use":
        return await useDictationVoice(args[0]);
      case "dictation_voice_remove":
        return await removeDictationVoice(args[0]);
      case "app_update_state":
        return appUpdateState();
      case "app_update_check":
        return await checkAppUpdate();
      case "app_about":
        return appAbout();
      case "zoom_percent":
        return zoomPercent(getCurrentZoomLevel());
      case "zoom_set":
        if (args[0] !== "in" && args[0] !== "out" && args[0] !== "reset") throw new Error("Tamaño inválido.");
        applyZoomAction(args[0]);
        return zoomPercent(getCurrentZoomLevel());
      case "app_update_install":
        return { ok: await installAppUpdate() };
      case "relaunch_app":
        holdAppUpdate();
        break;
      case "official_package_status":
      case "official_package_import":
      case "official_package_download":
      case "official_package_cancel":
      case "official_package_data": {
        const [id] = args;
        if (method === "official_package_data" && args.length === 1 && isCommunityId(id)) return dataSummary(id);
        if (args.length !== 1 || !isOfficialModuleId(id)) throw new Error("Módulo oficial inválido.");
        const delivery = officialDeliveries[id];
        if (method === "official_package_status") return delivery.status();
        if (method === "official_package_cancel") return delivery.cancel();
        if (method === "official_package_download") return delivery.download();
        if (method === "official_package_import") return delivery.change("import", appWindow());
        return dataSummary(id);
      }
      case "community_list": {
        const [refresh] = args;
        return refresh === true ? await community().refresh() : { modules: community().list(), offline: false };
      }
      case "community_install": {
        const [id, sha256] = args;
        if (args.length !== 2 || !isCommunityId(id) || typeof sha256 !== "string") throw new Error("Módulo inválido.");
        await community().install(id, sha256);
        return { modules: community().list(), offline: false };
      }
      case "community_uninstall": {
        const [id, shown] = args;
        if (args.length > 2 || !isCommunityId(id)) throw new Error("Módulo inválido.");
        const data = await removeModule(id, args.length === 2 ? [shown] : [], () => { community().uninstall(id); });
        return { modules: community().list(), offline: false, ...data };
      }
      case "official_package_uninstall": {
        const [id, shown] = args;
        if (args.length > 2 || !isOfficialModuleId(id)) throw new Error("Módulo oficial inválido.");
        let next: unknown;
        const data = await removeModule(id, args.length === 2 ? [shown] : [], async () => {
          next = await officialDeliveries[id].change("uninstall", appWindow());
          declineModules([id]); // removing it is an answer: do not offer it again
        });
        return { ...(next as object), ...data };
      }
      case "vault_trash": {
        const state = getAppState();
        return state ? readTrash(state) : null;
      }
      case "vault_trash_restore":
      case "vault_trash_delete": {
        const [vault, id, stamp] = args;
        if (args.length !== 3 || !(isOfficialModuleId(id) || isCommunityId(id)) || typeof stamp !== "string") throw new Error("Copia inválida.");
        if (method === "vault_trash_delete") deleteTrashed(shownVault(vault), id, stamp);
        else if (isOfficialModuleId(id)) await officialDeliveries[id].whileOff(() => restoreTrashed(shownVault(vault), id, stamp));
        else {
          closeCommunityGuests(id);
          restoreTrashed(shownVault(vault), id, stamp);
        }
        return { ok: true };
      }
      case "vault_trash_empty": {
        const [vault, files] = args;
        if (args.length !== 2 || typeof files !== "number") throw new Error("Papelera inválida.");
        emptyTrash(shownVault(vault), files);
        return { ok: true };
      }
      case "official_module_notices": {
        const status = (id: OfficialModuleId) => officialDeliveries[id].status()?.status;
        const state = getAppState();
        const declined = declinedModules();
        const ids = OFFICIAL_MODULES.map((m) => m.id);
        const optional = ids.filter((id) => !isIncluded(id));
        const suggested = state ? modulesWithData(state).filter((id) => status(id) === "missing" && !declined.includes(id)) : [];
        return {
          outdated: ids.filter((id) => status(id) === "outdated"),
          suggested,
          // Nothing installed, nothing to recover and never answered: the first time.
          welcome: optional.every((id) => status(id) === "missing" && !declined.includes(id)) && !suggested.length && !welcomeSkipped(),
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
