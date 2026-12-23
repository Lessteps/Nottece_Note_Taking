// Where community modules run. Each one is a guest page in its own process and its own session, with no Node, no network
// and no permissions. Its only way out is `nv-community`, answered here according to what the user accepted.

import { ipcMain, protocol, session, webContents, type Session, type WebContents } from "electron";
import path from "node:path";
import { APP_DATA_DIR } from "../src/api/appConfig";
import { createCommunityApi } from "../src/api/communityApi";
import { isCommunityId } from "../src/api/communityCatalog";
import { COMMUNITY_BASE, CommunityModules, fetchSmall } from "../src/api/communityModules";
import { getAppState } from "../src/api/registry";
import { ApiError } from "../src/core/errors";
import { COMMUNITY_SCHEME, communityUrl } from "../src/lib/community";
import { getPreloadPath } from "./windowFactory";

/**
 * The page may run its own script and style and draw its own images: nothing else, and nothing from outside.
 * `sandbox` without `allow-same-origin` keeps it from reaching into an empty frame, which is born with a WebRTC of its own (see preload.ts).
 */
const CSP = "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; "
  + "connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

let modules: CommunityModules | null = null;
export function community(): CommunityModules {
  if (!modules) {
    // Isolated QA never asks GitHub: it is given a local server, or nothing.
    const base = process.env.NV_E2E_HOME ? process.env.NV_E2E_COMMUNITY_URL : COMMUNITY_BASE;
    modules = new CommunityModules(
      path.join(APP_DATA_DIR, "community-modules"),
      (file, max) => (base ? fetchSmall(new URL(file, base).href, max) : Promise.reject(new Error("sin servidor"))),
      closeCommunityGuests,
    );
  }
  return modules;
}

/** Before the app is ready: gives each module an origin of its own. */
export function registerCommunityScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: COMMUNITY_SCHEME, privileges: { standard: true, secure: true } }]);
}

const sessions = new Map<string, Session>();
const partition = (id: string): string => `community-${id}`; // without "persist:": it keeps nothing on disk

function sessionFor(id: string): Session {
  const known = sessions.get(id);
  if (known) return known;
  const own = session.fromPartition(partition(id));
  const home = communityUrl(id);
  own.protocol.handle(COMMUNITY_SCHEME, (request) => {
    const page = request.method === "GET" && request.url === home ? community().page(id) : null;
    if (!page) return new Response("Este módulo no se puede abrir. Desinstálalo y vuelve a instalarlo desde la Tienda.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    return new Response(new Uint8Array(page), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": CSP, "Cache-Control": "no-store", "X-DNS-Prefetch-Control": "off", "Referrer-Policy": "no-referrer" },
    });
  });
  // Three independent locks on the network: the page policy above, this filter, and a proxy that goes nowhere.
  own.webRequest.onBeforeRequest((details, done) => done({ cancel: details.url !== home && !/^(?:data|blob):/.test(details.url) }));
  void own.setProxy({ mode: "fixed_servers", proxyRules: "http://127.0.0.1:9", proxyBypassRules: "<-loopback>" });
  own.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  own.setPermissionCheckHandler(() => false);
  own.setDevicePermissionHandler(() => false);
  own.on("will-download", (event) => event.preventDefault());
  sessions.set(id, own);
  return own;
}

/** For `will-attach-webview`: true when the guest is a community module that may run, already locked down. */
export function prepareCommunityGuest(webPreferences: Electron.WebPreferences, params: Record<string, string>): boolean {
  const id = /^nvcommunity:\/\/([a-z0-9-]+)\/$/.exec(params.src ?? "")?.[1];
  if (!id || !isCommunityId(id) || !community().running(id)) return false;
  sessionFor(id);
  params.partition = partition(id);
  delete params.allowpopups;
  webPreferences.preload = getPreloadPath();
  webPreferences.additionalArguments = ["--nv-community"];
  webPreferences.nodeIntegrationInSubFrames = true; // only so the preload also runs in its frames; there is no Node (sandbox)
  webPreferences.disableDialogs = true;
  webPreferences.webviewTag = false;
  webPreferences.enableWebSQL = false;
  return true;
}

const isHome = (url: string, id: string): boolean => url.split("#")[0] === communityUrl(id);

const guests = new Map<number, { id: string; call: ReturnType<typeof createCommunityApi> }>();

/** For `did-attach-webview`: true when it is ours. */
export function adoptCommunityGuest(guest: WebContents): boolean {
  const id = [...sessions].find(([, own]) => own === guest.session)?.[0];
  if (!id) return false;
  const module = community().running(id);
  const app = getAppState();
  if (!module || !app) {
    guest.close();
    return true;
  }
  const key = guest.id;
  guests.set(key, { id, call: createCommunityApi(app, module) });
  guest.once("destroyed", () => guests.delete(key));
  guest.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  guest.setWindowOpenHandler(() => ({ action: "deny" }));
  // It is one page: it goes nowhere else, not even to send something in the address.
  const stay = (event: { preventDefault: () => void }) => event.preventDefault();
  guest.on("will-navigate", stay);
  guest.on("will-frame-navigate", stay);
  guest.on("will-redirect", stay);
  // `about:blank` asks nobody: the page ends if it leaves its address. A `#section` is still the same page.
  guest.on("did-navigate", (_event, url) => { if (!isHome(url, id)) guest.close(); });
  return true;
}

/** Ends every open copy of a module (updated, removed, withdrawn, or its data is about to change), or of all of them. */
export function closeCommunityGuests(id?: string): void {
  for (const [key, guest] of guests) {
    if (id !== undefined && guest.id !== id) continue;
    guests.delete(key); // from now on it gets no answer, even while it closes
    webContents.fromId(key)?.close();
  }
}

export function registerCommunityIpc(): void {
  ipcMain.handle("nv-community", async (event, request: unknown) => {
    const guest = guests.get(event.sender.id);
    const frame = event.senderFrame;
    if (!guest || !frame || frame !== event.sender.mainFrame || !isHome(frame.url, guest.id)) throw new Error("Llamada no autorizada.");
    const start = performance.now();
    try {
      return { value: await guest.call(request) };
    } catch (error) {
      // Only messages written for people: others may carry paths of this computer.
      return { error: error instanceof ApiError ? error.message : "No se pudo completar la operación." };
    } finally {
      // The module waits longer the more it asked for, so it never takes more than a part of the time of the app.
      const spent = performance.now() - start;
      if (spent > 5) await new Promise((done) => setTimeout(done, Math.min(spent * 3, 2000)));
    }
  });
}
