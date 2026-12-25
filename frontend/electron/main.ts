import { app, BrowserWindow, Menu, session } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerIpc } from "./ipc";
import { desktopHost } from "./desktopHost";
import { officialDeliveries } from "./exerciseDelivery";
import { startFinanceNotifier } from "./financeNotifier";
import { startExerciseNotifier } from "./exerciseNotifier";
import { startReviewNotifier } from "./reviewNotifier";
import { keepModulesUpdated } from "../src/api/moduleUpdates";
import { getAppState, initRegistry, shutdownModuleBackgroundTasks, warmStudyIndex } from "../src/api/registry";
import { shutdownAllMediaServers } from "../src/api/media";

import fs from "node:fs";
import { AppConfig } from "../src/api/appConfig";
import { readGpuStatus } from "../src/api/gpuStatus";
import { browserManager } from "./browserManager";
import { appIndexFileUrl, getPreloadPath, isSecondaryWindow } from "./windowFactory";
import { hardenWindow } from "./windowGuards";
import { guardClose, mayDiscard, trackQuit } from "./closeGuard";
import { installCrashLog, watchWindowHealth } from "./crashLog";
import { closeCommunityGuests, registerCommunityIpc, registerCommunityScheme } from "./communityHost";
import { holdAppUpdate, startAppUpdates } from "./appUpdater";
import { installZoom } from "./zoom";
import { stopDictation } from "./dictation";
import { isAllowedClipboardRead, isAllowedInSecondaryWindow, isAllowedMediaCheck, isAllowedMediaRequest } from "./mediaPermission";

// The E2E vault is isolated by appConfig; Chromium storage, sessions and logs
// must use the same sandbox rather than the user's real Electron profile.
if (process.env.NV_E2E_HOME) {
  const profile = path.resolve(process.env.NV_E2E_HOME, "electron");
  fs.mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
  app.setPath("sessionData", profile);
}

// Allow HTML5 video and audio autoplay in embedded views
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// Cap V8 heap reasonably for large vaults (e.g. 12k+ notes) without triggering GC thrashing or OOM.
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=2048");
app.commandLine.appendSwitch("renderer-process-limit", "3");
app.commandLine.appendSwitch("disk-cache-size", "67108864");
app.commandLine.appendSwitch("media-cache-size", "33554432");

// Configure GPU and rendering switches before app ready to maximize performance and respect settings
try {
  if (process.platform === "linux" && !app.commandLine.hasSwitch("ozone-platform") && !app.commandLine.hasSwitch("ozone-platform-hint")) {
    const isWayland = process.env.XDG_SESSION_TYPE === "wayland" || Boolean(process.env.WAYLAND_DISPLAY);
    if (isWayland) {
      app.commandLine.appendSwitch("ozone-platform-hint", "auto");
    } else {
      app.commandLine.appendSwitch("ozone-platform", "x11");
    }
  }
  const passwordStore = linuxPasswordStore(process.platform, process.env, app.commandLine.hasSwitch("password-store"));
  if (passwordStore) app.commandLine.appendSwitch("password-store", passwordStore);
  const rendering = AppConfig.get_rendering();
  if (rendering.mode === "software") {
    app.disableHardwareAcceleration();
  } else {
    if (process.platform === "win32") {
      // Avoid SkiaGraphite / zero-copy compositor stalls on hybrid AMD/NVIDIA Windows GPUs.
      app.commandLine.appendSwitch("disable-features", "SkiaGraphite");
      app.commandLine.appendSwitch("use-angle", rendering.angle !== "default" ? rendering.angle : "d3d11");
    } else {
      app.commandLine.appendSwitch("ignore-gpu-blocklist");
      app.commandLine.appendSwitch("enable-gpu-rasterization");
      if (process.platform === "darwin") {
        app.commandLine.appendSwitch("enable-zero-copy");
      } else {
        app.commandLine.appendSwitch("disable-features", "UseChromeOSDirectVideoDecoder");
      }
      if (rendering.angle !== "default") {
        app.commandLine.appendSwitch("use-angle", rendering.angle);
      }
    }
    if (rendering.angle === "vulkan") {
      app.commandLine.appendSwitch("enable-features", "Vulkan");
    }
  }
} catch (e) {
  console.warn("Failed to apply rendering command-line switches:", e);
}

export async function gpuStatus() {
  return readGpuStatus();
}

// The bundle is loaded as an ES module, where __dirname is undefined.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.env.VITE_DEV_SERVER_URL;

import { FileWatcherService, type WatchEvent } from "../src/core/fileWatcher";
import { killAllChecks } from "../src/core/ppractice/checks";
import { stopAllCli } from "../src/core/cliRunner";
import { createVaultChangeNotifier } from "../src/core/vaultChange";
import { isMentorPlanPath } from "../src/core/vaultFormat";
import { invalidateVaultCaches } from "../src/api/vaultInvalidate";
import { isOwnSaveEcho } from "../src/core/ownWrites";
import { linuxPasswordStore } from "./passwordStore";

let win: BrowserWindow | null = null;
let fileWatcher: FileWatcherService | null = null;
let relaunching = false;

/** Vault events reach every window, secondary ones included, not only the main one. */
function broadcast(channel: string, ...args: unknown[]): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, ...args);
  }
}

export function restartFileWatcher(root?: string) {
  if (fileWatcher) {
    fileWatcher.stop();
    fileWatcher = null;
  }
  const target = root ?? getAppState()?.root;
  if (target && fs.existsSync(target)) {
    const notify = createVaultChangeNotifier((rels) => {
      if (fileWatcher !== watcher) return;
      const plansOnly = rels.every(isMentorPlanPath);
      if (!plansOnly) invalidateVaultCaches(target);
      broadcast("vault-content-changed", plansOnly);
    });
    const watcher = new FileWatcherService(target, (event: WatchEvent) => {
      if (isMentorPlanPath(event.relPath)) {
        if (isOwnSaveEcho(event.eventType, event.fullPath, fs.existsSync)) return;
        notify(event.relPath);
        return;
      }
      broadcast("vault-watch-event", event);
      // el eco del autoguardado de una nota que se está editando no es un cambio de fuera: no invalida índices ni manda releer planes y temas
      if (isOwnSaveEcho(event.eventType, event.fullPath, fs.existsSync)) return;
      notify(event.relPath);
    });
    fileWatcher = watcher;
    watcher.start();
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    backgroundColor: "#191919",
    autoHideMenuBar: true,
    // The app draws its own title bar: one row with the tab strip, the sync
    // status and the window controls. Without `frame: false` Windows puts its
    // own title bar above that one and the interface loses the space.
    frame: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  win.on("maximize", () => win?.webContents.send("nv-window-state", { maximized: true }));
  win.on("unmaximize", () => win?.webContents.send("nv-window-state", { maximized: false }));
  const state = getAppState();
  if (state) state.window = win;
  browserManager.setWindow(win);
  hardenWindow(win, DEV_URL, appIndexFileUrl());
  guardClose(win);
  watchWindowHealth(win);
  installZoom(win);
  // Ctrl+R (or Cmd+R): full app relaunch in built Electron (reloads both main.js backend and dist/ UI)
  // so the user never has to manually close and reopen Nottece after a rebuild.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const mod = input.control || input.meta;
    if (!mod || input.alt) return;
    if (input.key.toLowerCase() === "r") {
      event.preventDefault();
      if (relaunching) return;
      relaunching = true;
      const targetWin = win;
      void (async () => {
        // Save pending edits in every window: app.exit() below skips the normal close.
        for (const window of BrowserWindow.getAllWindows()) {
          if (!(await mayDiscard(window))) return;
        }
        try {
          targetWin?.webContents.session.flushStorageData();
        } catch {
          // ignore
        }
        if (DEV_URL && !input.shift) {
          targetWin?.webContents.reloadIgnoringCache();
          return;
        }
        // Small tick so Chromium flushes LevelDB localStorage cleanly before relaunch
        await new Promise((r) => setTimeout(r, 60));
        killAllChecks();
        shutdownAllMediaServers();
        browserManager.destroy();
        fileWatcher?.stop();
        holdAppUpdate();
        app.releaseSingleInstanceLock();
        app.relaunch();
        app.exit(0);
      })().finally(() => { relaunching = false; });
    }
  });
  restartFileWatcher();
  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(__dirname, "../dist/index.html"));
}

// A module page must not reach the network, not even to look up the name of a server.
app.commandLine.appendSwitch("blink-settings", "dnsPrefetchingEnabled=false");
installCrashLog();
registerCommunityScheme();
trackQuit();

// One instance per profile. A second one shares the same storage (LevelDB lock, config), so
// Chromium made it wait ~6 s on its first localStorage read (measured: 170 ms alone, 6 090 ms
// with another instance open) and both could write the same files. Opening the app again just
// brings the existing window to the front. Isolated test runs (NV_E2E_HOME) skip the lock.
const gotInstanceLock = Boolean(process.env.NV_E2E_HOME) || app.requestSingleInstanceLock();
if (!gotInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

app.whenReady().then(async () => {
  if (!gotInstanceLock) return;
  // Deny browser permissions by default on the app session; allow ONLY the camera, the microphone and reading the
  // clipboard, from the top-level frame of the app's own windows (never geolocation, nor foreign views).
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const det = details as { mediaTypes?: readonly string[]; isMainFrame?: boolean } | undefined;
    const isMain = Boolean(win && !win.isDestroyed() && wc === win.webContents && det?.isMainFrame !== false);
    const isSecondary = isSecondaryWindow(wc) && det?.isMainFrame !== false;
    cb(isAllowedMediaRequest(isMain, permission, det?.mediaTypes) || isAllowedInSecondaryWindow(isSecondary, permission, det?.mediaTypes) || isAllowedClipboardRead(isMain, permission));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => {
    const det = details as { mediaType?: string; isMainFrame?: boolean } | undefined;
    const isMain = Boolean(win && !win.isDestroyed() && wc === win.webContents && det?.isMainFrame !== false);
    const isSecondary = isSecondaryWindow(wc) && det?.isMainFrame !== false;
    return isAllowedMediaCheck(isMain, permission, det?.mediaType) || isAllowedInSecondaryWindow(isSecondary, permission, [det?.mediaType]) || isAllowedClipboardRead(isMain, permission);
  });
  // The app has its own custom top bar; drop Electron's native File/Edit/View menu.
  Menu.setApplicationMenu(null);
  // Exercise remains bundled by default. Only isolated QA can boot without it.
  const state = initRegistry(undefined, {
    exerciseEnabled: !(process.env.NV_E2E_HOME && process.env.NV_E2E_WITHOUT_EXERCISE === "1"),
  });
  state.host = desktopHost;
  state.onVaultOpened = (root) => {
    closeCommunityGuests(); // what they have in memory belongs to the other vault
    restartFileWatcher(root);
  };
  for (const delivery of Object.values(officialDeliveries)) await delivery.init();
  registerIpc();
  registerCommunityIpc();
  createWindow();
  startReviewNotifier();
  startFinanceNotifier();
  startExerciseNotifier();
  startAppUpdates();
  // After an app update the installed modules need the package of the new version.
  void keepModulesUpdated(Object.values(officialDeliveries));
  // The first study view of a cold process used to wait ~30 s for the whole vault
  // to be read (measured over 2 107 notes). Warming it here, in the background and
  // in batches, takes that off the click; nothing is waiting for the result.
  setTimeout(() => {
    void warmStudyIndex()
      .then((r) => console.log(`study index warm: ${r.notes} notes in ${r.ms} ms`))
      .catch((e) => console.warn("study index warm failed:", e));
  }, 200);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// Not in "before-quit": the user can still cancel the quit while a window has unsaved edits.
app.on("will-quit", () => {
  killAllChecks();
  shutdownModuleBackgroundTasks();
  shutdownAllMediaServers();
  stopAllCli();
  browserManager.destroy();
  void stopDictation();
  fileWatcher?.stop();
});
