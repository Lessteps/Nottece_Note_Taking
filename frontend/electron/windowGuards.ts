import { shell, type BrowserWindow } from "electron";
import { browserManager } from "./browserManager";
import { adoptCommunityGuest, prepareCommunityGuest } from "./communityHost";
import { isAllowedWebviewSrc, isAppUrl, isExternalWebUrl } from "../src/core/urlPolicy.js";

/**
 * The defenses every app window needs: no Node or preload in the embedded <webview>, links go to the OS
 * browser only when they are http(s), and the window never navigates away from the app.
 */
export function hardenWindow(win: BrowserWindow, devUrl: string | undefined, indexFileUrl?: string): void {
  // The <webview> is third-party content: never with Node, no preload of its own, only the browser partition.
  win.webContents.on("will-attach-webview", (_event, webPreferences, params) => {
    delete (webPreferences as { preload?: string }).preload;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
    if (prepareCommunityGuest(webPreferences, params)) return;
    // Fixed instead of blocked (blocking leaves the browser black): always the app partition, only web origins.
    params.partition = "persist:nvweb";
    if (params.src && !isAllowedWebviewSrc(params.src)) params.src = "about:blank";
  });
  win.webContents.on("did-attach-webview", (_event, guestContents) => {
    if (!adoptCommunityGuest(guestContents)) browserManager.attachGuest(guestContents);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalWebUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (isAppUrl(url, devUrl, indexFileUrl)) return;
    e.preventDefault();
    if (isExternalWebUrl(url)) void shell.openExternal(url);
  });
}
