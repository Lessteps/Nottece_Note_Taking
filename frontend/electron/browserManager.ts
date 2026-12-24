import { WebContentsView, BrowserWindow, net, shell, type Session, type WebContents } from "electron";
import { lookup } from "node:dns/promises";
import { blockedPageHtml, hostOf, normalizeUrl, WebStore } from "../src/core/webStore.js";
import { AppConfig } from "../src/api/appConfig.js";
import { getAppState } from "../src/api/registry.js";
import { googleSignInDataUrl, isGoogleSignIn } from "../src/core/webAuth.js";
import type { ApartPage, HostPage, PageMove } from "../src/core/desktopHost.js";
import { ApiError } from "../src/core/errors.js";
import { pageTool, type PageCommand, type PageField, type PageItem, type PageReading } from "../src/core/pageTool.js";
import { cleanRequestHeaders, cleanUserAgent } from "../src/core/webUserAgent.js";
import { zoomActionFor } from "../src/core/zoomLevel.js";
import { escapeHtml, isPublicAddress, isPublicHttpUrl, isSafeHttpUrl } from "../src/core/urlPolicy.js";
import { applyZoomAction } from "./zoom.js";

/** Reading a page for the chat: how long it is waited for, how much of it, and a JavaScript world apart from its own. */
const READ_PAGE_MS = 5000;
const READ_PAGE_CHARS = 200_000;
const READ_PAGE_ITEMS = 600;
const READ_PAGE_WORLD = 1717;
/** How long a page may take to open before the chat reads what there is. */
const PAGE_LOAD_MS = 15_000;
/** The same for the ones it reads several at once, and how much of each. */
const APART_LOAD_MS = 9000;
const APART_CHARS = 20_000;
/** With less text than this, a page that is still loading is waited for, this long at most. */
const LITTLE_TEXT = 200;
const MORE_TEXT_MS = 3000;

/** How long after opening a page its title is written in the history. */
const TITLE_MS = 15_000;
/** The same address but for the part after the #. */
const samePlace = (a: string, b: string): boolean => a.split("#")[0] === b.split("#")[0];

const pause = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

const LEADS_HOME = "Lleva a una dirección que no se abre sola.";
/** Does an address of the web lead to the person's own network? By its name, or by where that name takes. */
async function leadsHome(ses: Session, raw: string, from: string): Promise<boolean> {
  const { hostname, protocol } = new URL(raw);
  if (!/^https?:$/.test(protocol) || hostname === from) return false;
  if (!isPublicHttpUrl(raw)) return true;
  // A name that is not found cannot be opened either.
  const found = await Promise.race([ses.resolveHost(hostname).catch(() => null), pause(3000).then(() => null)]);
  return (found?.endpoints ?? []).some((e) => !isPublicAddress(e.address));
}

/** Reads a page whose document is complete, again if it is still writing its text. */
async function readWhenWritten<T extends { text: string }>(wc: WebContents, read: () => Promise<T | null>): Promise<T | null> {
  for (const end = Date.now() + MORE_TEXT_MS; ; await pause(400)) {
    const page = await read();
    if (!page || page.text.trim().length >= LITTLE_TEXT || wc.isDestroyed() || !wc.isLoadingMainFrame() || Date.now() > end) return page;
  }
}

export interface BrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserState {
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
  /** The site's icon, inlined as a data URL so the renderer can show it (its CSP blocks remote images). */
  favicon: string;
  /** Whether the native view is currently attached to the window. */
  attached: boolean;
}

function errorPageHtml(url: string, errorDescription: string, errorCode: number): string {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Error al cargar la página</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #131317;
      color: #e6e6eb;
      font-family: system-ui, -apple-system, sans-serif;
      padding: 24px;
      box-sizing: border-box;
    }
    .card {
      max-width: 460px;
      width: 100%;
      background: #1b1b22;
      border: 1px solid #2b2b36;
      border-radius: 12px;
      padding: 24px;
    }
    h1 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
    p { margin: 0 0 12px; font-size: 13px; color: #9ca0b0; line-height: 1.5; word-break: break-all; }
    code { font-family: monospace; font-size: 11.5px; color: #cbd0df; background: #131317; padding: 3px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>No se pudo abrir esta página</h1>
    <p>Verifica la dirección escrita o tu conexión a internet e inténtalo de nuevo.</p>
    <p><code>${escapeHtml(url)}</code></p>
    <p><code>${escapeHtml(errorDescription || "ERR_FAILED")} (${Number(errorCode)})</code></p>
  </div>
</body>
</html>`;
}

export class BrowserManager {
  private view: WebContentsView | null = null;
  private guestWc: WebContents | null = null;
  private configuredWcs = new WeakSet<WebContents>();
  private headersConfigured = false;
  private win: BrowserWindow | null = null;
  private attached = false;
  private currentUrl = "https://www.google.com";
  private currentTitle = "";
  /** The last address the interface asked for. */
  /** Pages whose document is complete, though their pictures may still be coming. */
  private readable = new WeakSet<WebContents>();
  /** Pages the chat opens by itself, with the site it comes from: from there it does not reach the person's own network. */
  private guarded = new Map<WebContents, { host: string; why: string }>();
  /** Pages being read apart. Their views are kept here: one that nobody holds is destroyed while it loads. */
  private apart = new Map<WebContents, WebContentsView>();
  private asked = { url: "", at: 0 };
  /** What the chat last read of the page that is open. */
  private seen: HostPage | null = null;
  private isLoading = false;
  private currentFavicon = "";
  private meterTimer: NodeJS.Timeout | null = null;
  /** The page the notice on its way takes the place of. */
  private closed = "";
  /** The last visit written in the history: its address, its place in the page's own history, and when. */
  private visit = { url: "", index: -1, at: 0 };
  private lastBounds: BrowserBounds | null = null;

  /** What the person's rules say about an address, with the time spent today up to this second. */
  private check(url: string): [boolean, string] {
    const state = getAppState();
    return state ? new WebStore(state.root).restrictions().check(url, state.webMeter.today()) : [true, ""];
  }

  /** Puts the notice in place of a page the rules do not allow. Returns whether it did. */
  private block(wc: WebContents, url: string): boolean {
    const [allowed, reason] = this.check(url);
    if (allowed) return false;
    this.closed = url;
    void wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(blockedPageHtml(url, reason))}`).catch(() => undefined);
    return true;
  }

  /** Behind the notice stays the page it closed: going back would open it, and close it, again and again. */
  private forgetClosed(wc: WebContents): void {
    const history = wc.navigationHistory;
    const before = history.getActiveIndex() - 1;
    if (this.closed && before >= 0 && history.getEntryAtIndex(before)?.url === this.closed) history.removeEntryAtIndex(before);
    this.closed = "";
  }

  private onScreen(): boolean {
    return this.attached && Boolean(this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.win.isMinimized());
  }

  setWindow(win: BrowserWindow) {
    this.win = win;
  }

  private activeWebContents(): WebContents | null {
    if (this.guestWc && !this.guestWc.isDestroyed()) {
      return this.guestWc;
    }
    if (this.view && !this.view.webContents.isDestroyed()) {
      return this.view.webContents;
    }
    return null;
  }

  /**
   * Binds the `<webview>` guest WebContents created in the renderer so all
   * navigation, content restrictions, history, favicons and usage metering run
   * directly on the visible DOM-embedded surface.
   */
  attachGuest(wc: WebContents): void {
    this.guestWc = wc;
    this.attached = true;
    // It brings its own page: announcing the one before would send the interface back to it.
    this.currentUrl = "";
    this.currentTitle = "";

    // Ensure no legacy native WebContentsView overlay stays attached
    if (this.win && !this.win.isDestroyed() && this.view) {
      try {
        this.view.setVisible(false);
        this.win.contentView.removeChildView(this.view);
      } catch {
        // Ignore
      }
    }

    this.configureWebContents(wc);

    wc.once("destroyed", () => {
      if (this.guestWc === wc) {
        this.guestWc = null;
      }
    });

    this.notifyState();
  }

  /**
   * Converts renderer CSS coordinates (from getBoundingClientRect) into window
   * Device Independent Pixels (DIPs) taking the window's zoom factor into account.
   */
  private toDipBounds(bounds: BrowserBounds): BrowserBounds {
    if (!this.win || this.win.isDestroyed()) {
      return {
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.max(0, Math.round(bounds.width)),
        height: Math.max(0, Math.round(bounds.height)),
      };
    }
    const zf = this.win.webContents.getZoomFactor();
    const factor = Number.isFinite(zf) && zf > 0 ? zf : 1;
    return {
      x: Math.round(bounds.x * factor),
      y: Math.round(bounds.y * factor),
      width: Math.max(0, Math.round(bounds.width * factor)),
      height: Math.max(0, Math.round(bounds.height * factor)),
    };
  }

  /**
   * Synchronizes the embedded browser's zoom level with the application window,
   * and recalculates DIP bounds for the current layout.
   */
  syncZoom(level: number): void {
    const wc = this.activeWebContents();
    if (wc && !wc.isDestroyed()) {
      wc.setZoomLevel(level);
    }
    if (!this.guestWc && this.lastBounds && this.attached && this.view) {
      this.view.setBounds(this.toDipBounds(this.lastBounds));
    }
  }

  /** What every page of the web shares, whoever opens it. */
  private configureSession(wc: WebContents): void {
    if (this.headersConfigured) return;
    this.headersConfigured = true;
    wc.session.on("will-download", (event, _item, from) => {
      if (this.apart.has(from)) event.preventDefault();
    });
    // Before each document leaves, redirects included.
    const ses = wc.session;
    ses.webRequest.onBeforeRequest({ urls: ["<all_urls>"], types: ["mainFrame", "subFrame"] }, (details, callback) => {
      const guard = details.webContents && this.guarded.get(details.webContents);
      if (!guard) return callback({});
      void leadsHome(ses, details.url, guard.host).then((home) => {
        if (home && details.resourceType === "mainFrame") guard.why = LEADS_HOME;
        callback({ cancel: home });
      });
    });
    // Páginas web de terceros: sin cámara, micrófono, ubicación, notificaciones ni nada más salvo lo imprescindible
    const ALLOWED = new Set(["fullscreen", "clipboard-sanitized-write"]);
    wc.session.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED.has(permission)));
    wc.session.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission));
    wc.session.webRequest.onBeforeSendHeaders((details, callback) => {
      callback({ requestHeaders: cleanRequestHeaders(details.requestHeaders) as Record<string, string> });
    });
  }

  private watchDocument(wc: WebContents): void {
    wc.on("did-start-navigation", (details) => {
      if (details.isMainFrame && !details.isSameDocument) this.readable.delete(wc);
    });
    wc.on("dom-ready", () => this.readable.add(wc));
  }

  private configureWebContents(wc: WebContents): void {
    if (this.configuredWcs.has(wc)) return;
    this.configuredWcs.add(wc);

    // Follow the application window's zoom scale so web pages match interface sizing
    if (this.win && !this.win.isDestroyed()) {
      wc.setZoomLevel(this.win.webContents.getZoomLevel());
    }

    // Allow Ctrl + Plus / Minus / 0 zoom shortcuts inside the web view as well
    wc.on("before-input-event", (event, input) => {
      const action = zoomActionFor(input);
      if (!action) return;
      event.preventDefault();
      applyZoomAction(action);
    });

    // Present as a plain Chrome: WhatsApp Web and similar sites turn Electron away with
    // "update your browser" because of the Electron/app tokens and the "Electron" client-hint brand.
    const ua = cleanUserAgent(wc.getUserAgent());
    wc.setUserAgent(ua);
    wc.session.setUserAgent(ua);
    this.configureSession(wc);

    this.watchDocument(wc);

    wc.on("did-start-loading", () => {
      this.isLoading = true;
      this.currentFavicon = "";
      this.notifyState();
    });

    wc.on("did-stop-loading", () => {
      this.isLoading = false;
      this.titleVisit(wc.getURL(), wc.getTitle());
      this.notifyState();
    });

    wc.on("did-navigate", (_e, url) => {
      this.seen = null;
      if (!url.startsWith("data:text/html")) {
        this.currentUrl = url;
        this.currentTitle = wc.getTitle();
        // What the interface opens by itself does not go through `will-navigate`.
        if (!this.block(wc, url)) this.recordVisit(wc, url, false);
      } else this.forgetClosed(wc);
      this.notifyState();
    });

    // Sites like YouTube change the address without loading another document.
    wc.on("did-navigate-in-page", (_e, url, isMainFrame) => {
      if (!isMainFrame) return;
      if (!url.startsWith("data:text/html")) {
        this.currentUrl = url;
        if (!this.block(wc, url)) this.recordVisit(wc, url, true);
      }
      this.notifyState();
    });

    wc.on("page-title-updated", (_e, title) => {
      this.currentTitle = title;
      this.titleVisit(wc.getURL(), title);
      this.notifyState();
    });

    wc.on("did-fail-load", (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return; // Ignore ERR_ABORTED (-3)
      this.isLoading = false;
      const failedUrl = validatedURL || this.currentUrl;
      void wc
        .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorPageHtml(failedUrl, errorDescription, errorCode))}`)
        .catch(() => undefined);
      this.notifyState();
    });

    // The renderer cannot load remote images, so the icon is fetched here and
    // handed over as a data URL; the rail falls back to a monogram without it.
    wc.on("page-favicon-updated", (_e, favicons) => {
      const icon = favicons[0];
      if (icon) void this.loadFavicon(icon);
    });

    wc.setWindowOpenHandler(({ url }) => {
      if (isGoogleSignIn(url)) {
        void shell.openExternal(url);
        return { action: "deny" };
      }
      if (!this.check(url)[0]) return { action: "deny" };
      if (/^https?:/i.test(url)) {
        try {
          const currentHost = hostOf(this.currentUrl || wc.getURL());
          const targetHost = hostOf(url);
          if (currentHost && targetHost && currentHost === targetHost) {
            void this.navigate(url);
          } else {
            void shell.openExternal(url);
          }
        } catch {
          void shell.openExternal(url);
        }
      }
      return { action: "deny" };
    });

    const checkNavigation = (e: Electron.Event, url: string) => {
      if (!isSafeHttpUrl(url) && url !== "about:blank") {
        e.preventDefault();
        return;
      }
      // Google no deja iniciar sesión en un navegador integrado: se abre en el del sistema y aquí se explica
      if (isGoogleSignIn(url)) {
        e.preventDefault();
        void shell.openExternal(url);
        void wc.loadURL(googleSignInDataUrl()).catch(() => undefined);
        return;
      }
      if (this.block(wc, url)) e.preventDefault();
    };

    wc.on("will-navigate", (e, url) => checkNavigation(e, url));
    wc.on("will-redirect", (e, url) => checkNavigation(e, url));
    // Frames inside the page (iframes) navigate without will-navigate: hold them to the same
    // restrictions. A blocked frame is only stopped; the blocked-page notice is for the whole tab.
    wc.on("will-frame-navigate", (details) => {
      if (details.isMainFrame || !isSafeHttpUrl(details.url)) return;
      if (!this.check(details.url)[0]) details.preventDefault();
    });

    if (!this.meterTimer) {
      this.meterTimer = setInterval(() => {
        const page = this.webPage();
        if (!page || !this.onScreen()) return;
        const url = page.getURL();
        getAppState()?.webMeter.tick(hostOf(url), 1);
        // The time can run out, or the rules change, with the page open.
        this.block(page, url);
      }, 1000);
    }
  }

  ensureView(): WebContentsView {
    if (this.view) return this.view;

    this.view = new WebContentsView({
      webPreferences: {
        partition: "persist:nvweb",
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        plugins: true,
      },
    });

    try {
      this.view.setBackgroundColor("#ffffff");
    } catch {
      // Ignore if unsupported
    }

    this.configureWebContents(this.view.webContents);
    return this.view;
  }

  private notifyState() {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.webContents.send("nv-browser-state", this.getState());
  }

  private recordHistory(url: string, title: string) {
    if (!url.startsWith("http://") && !url.startsWith("https://")) return;
    const state = getAppState();
    if (!state) return;
    const store = new WebStore(state.root);
    store.addHistory(url, title);
  }

  /** Writes a visit. Inside the same document, a change in the same place or of the part after the # is the same visit. */
  private recordVisit(wc: WebContents, url: string, inPage: boolean): void {
    const index = wc.navigationHistory.getActiveIndex();
    if (inPage && (index === this.visit.index || samePlace(url, this.visit.url))) return;
    this.visit = { url, index, at: Date.now() };
    // Of a document that has just arrived, the title is not known yet.
    this.recordHistory(url, inPage ? wc.getTitle() : "");
  }

  /** Some pages change their title all the time: only the first moments count. */
  private titleVisit(url: string, title: string): void {
    const state = getAppState();
    if (state && samePlace(url, this.visit.url) && Date.now() - this.visit.at < TITLE_MS) new WebStore(state.root).titleHistory(this.visit.url, title);
  }

  /** The web page that is open, or null: the app's own notices are not one. */
  private webPage(): WebContents | null {
    const wc = this.activeWebContents();
    return wc && /^https?:\/\//i.test(wc.getURL()) ? wc : null;
  }

  /** Waits until the page can be read, and a little more: pages go on by themselves after a click. Not for its pictures. */
  private async settle(): Promise<void> {
    const end = Date.now() + PAGE_LOAD_MS;
    for (let quiet = 0; quiet < 3 && Date.now() < end; ) {
      await pause(150);
      const wc = this.activeWebContents();
      const url = wc?.getURL() ?? "";
      const ready = wc && (!wc.isLoadingMainFrame() || this.readable.has(wc)) && url && url !== "about:blank";
      quiet = ready ? quiet + 1 : 0;
    }
  }

  /** Reads the open page once it has something to read. */
  private async readReady(): Promise<HostPage | null> {
    const wc = this.webPage();
    return wc && readWhenWritten(wc, () => this.read(false));
  }

  /** Goes to an address in the open browser, for the chat, and reads it. */
  async openPage(url: string): Promise<HostPage | null> {
    const wc = this.activeWebContents();
    if (!wc) return null;
    const guard = { host: this.openHost(), why: "" };
    this.guarded.set(wc, guard);
    try {
      void this.navigate(url);
      await this.settle();
      // Still without a document: what it was waiting for could lead anywhere once nobody watches.
      if (!wc.isDestroyed() && wc.isLoadingMainFrame() && !this.readable.has(wc)) wc.stop();
      if (guard.why) throw new ApiError(guard.why);
      return await this.readReady();
    } finally {
      if (this.guarded.get(wc) === guard) this.guarded.delete(wc);
    }
  }

  /** The site that is open. */
  private openHost(): string {
    const url = this.webPage()?.getURL();
    return url ? new URL(url).hostname : "";
  }

  /** Reads several addresses at once, behind the open page. */
  readApart(urls: string[]): Promise<ApartPage[]> {
    return Promise.all(urls.map((url) => this.readOneApart(url)));
  }

  private async readOneApart(url: string): Promise<ApartPage> {
    const view = new WebContentsView({
      webPreferences: { partition: "persist:nvweb", contextIsolation: true, nodeIntegration: false, sandbox: true, disableDialogs: true, backgroundThrottling: false },
    });
    const wc = view.webContents;
    const guarded = { host: this.openHost(), why: "" };
    this.apart.set(wc, view);
    this.guarded.set(wc, guarded);
    try {
      this.configureSession(wc);
      wc.setUserAgent(cleanUserAgent(wc.getUserAgent()));
      wc.setAudioMuted(true);
      wc.setWindowOpenHandler(() => ({ action: "deny" }));
      view.setBounds({ x: 0, y: 0, width: 1280, height: 900 });
      let failed = "";
      const check = (to: string): string => {
        if (!isSafeHttpUrl(to) || (new URL(to).hostname !== guarded.host && !isPublicHttpUrl(to))) return LEADS_HOME;
        if (isGoogleSignIn(to)) return "Pide iniciar sesión.";
        const [allowed, reason] = this.check(to);
        return allowed ? "" : reason;
      };
      const guard = (e: { preventDefault(): void }, to: string, mainFrame: boolean): void => {
        const why = check(to);
        if (!why) return;
        e.preventDefault();
        if (mainFrame) failed = why;
      };
      wc.on("will-frame-navigate", (e) => guard(e, e.url, e.isMainFrame));
      wc.on("will-redirect", (e) => guard(e, e.url, e.isMainFrame));
      this.watchDocument(wc);
      wc.on("did-fail-load", (_e, code, _text, _url, mainFrame) => {
        if (mainFrame && code !== -3) failed ||= guarded.why || "No se pudo cargar.";
      });
      failed = check(url);
      if (failed) return { url, error: failed };

      const end = Date.now() + APART_LOAD_MS;
      void wc.loadURL(url).catch(() => undefined);
      // Three quiet moments in a row: what it does by itself right after opening.
      for (let quiet = 0; quiet < 3 && !failed; ) {
        if (Date.now() > end) return { url, error: "Tardó demasiado en cargar." };
        await pause(150);
        quiet = this.readable.has(wc) ? quiet + 1 : 0;
      }
      const reading = failed ? null : await readWhenWritten(wc, () => this.inPage(wc, { do: "read", chars: APART_CHARS, items: 0, main: true }));
      if (failed || !reading) return { url, error: failed || "No se pudo leer." };
      const at = wc.getURL();
      this.recordHistory(at, wc.getTitle());
      return { url: at, title: wc.getTitle(), text: reading.text };
    } catch (e) {
      return { url, error: e instanceof ApiError ? e.message : "No se pudo leer." };
    } finally {
      this.apart.delete(wc);
      this.guarded.delete(wc);
      if (!wc.isDestroyed()) wc.close();
    }
  }

  /** Waits for a page the interface has just been asked to open. */
  async waitFor(rawUrl: string): Promise<BrowserState> {
    const url = normalizeUrl(rawUrl);
    const start = Date.now();
    const arrived = (): boolean => (this.asked.url === url && this.asked.at >= start - 1000) || this.activeWebContents()?.getURL() === url;
    while (!arrived() && Date.now() < start + 6000) await pause(50);
    await this.settle();
    return this.getState();
  }

  /** Electron keeps the code waiting until the last picture has arrived. With the document complete there is no need. */
  private runApart(wc: WebContents, code: string): Promise<unknown> {
    if (this.readable.has(wc)) Object.defineProperty(wc, "isLoadingMainFrame", { configurable: true, value: () => false });
    try {
      return wc.executeJavaScriptInIsolatedWorld(READ_PAGE_WORLD, [{ code }], true);
    } finally {
      // It only asks when it is called.
      delete (wc as { isLoadingMainFrame?: unknown }).isLoadingMainFrame;
    }
  }

  /** The page's own code can neither see this nor change it: it runs in a world apart. */
  private async inPage(wc: WebContents, command: PageCommand): Promise<PageReading | null> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new ApiError("La página no respondió. Mira si tiene un aviso abierto.")), READ_PAGE_MS);
    });
    try {
      const code = `(${pageTool.toString()})(${JSON.stringify(command)})`;
      const answer = (await Promise.race([this.runApart(wc, code), late])) as ReturnType<typeof pageTool>;
      if ("error" in answer) throw new ApiError(answer.error);
      return "reading" in answer ? answer.reading : null;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      console.warn("[browserManager] page:", (e as Error).message);
      throw new ApiError("La página no dejó hacerlo.");
    } finally {
      clearTimeout(timer);
    }
  }

  private async read(screen: boolean): Promise<HostPage | null> {
    const wc = this.webPage();
    if (!wc) return null;
    const reading = await this.inPage(wc, { do: "read", chars: READ_PAGE_CHARS, items: READ_PAGE_ITEMS, screen });
    if (!reading) return null;
    const page: HostPage = { ...reading, url: wc.getURL(), title: wc.getTitle() };
    // What was numbered before keeps its number while the page is the same.
    const before = this.seen?.view === page.view ? this.seen.items : [];
    const numbers = new Set(page.items.map((i) => i.n));
    this.seen = { ...page, items: [...before.filter((i) => !numbers.has(i.n)), ...page.items].slice(-5000) };
    return page;
  }

  /** What the open page shows, for the chat. */
  async readPage(): Promise<HostPage | null> {
    if (this.activeWebContents()?.isLoadingMainFrame()) await this.settle();
    return this.readReady();
  }

  seenPage(): HostPage | null {
    return this.webPage() ? this.seen : null;
  }

  async movePage(to: PageMove): Promise<HostPage | null> {
    const wc = this.webPage();
    if (!wc) return null;
    if (to === "back" || to === "forward") {
      const history = wc.navigationHistory;
      if (!(to === "back" ? history.canGoBack() : history.canGoForward())) throw new ApiError(to === "back" ? "No hay una página anterior." : "No hay una página siguiente.");
      if (to === "back") history.goBack();
      else history.goForward();
      await this.settle();
      return this.read(false);
    }
    await this.inPage(wc, { do: "scroll", to });
    // Time for what the page brings while it is scrolled.
    await pause(700);
    return this.read(true);
  }

  async pressInPage(view: string, item: PageItem): Promise<void> {
    const wc = this.webPage();
    if (!wc) throw new ApiError("No hay ninguna página abierta en el navegador.");
    await this.inPage(wc, { do: "click", view, item });
    await this.settle();
  }

  async fillPage(view: string, fields: PageField[], send?: PageItem | true): Promise<void> {
    const wc = this.webPage();
    if (!wc) throw new ApiError("No hay ninguna página abierta en el navegador.");
    await this.inPage(wc, { do: "fill", view, fields });
    if (!send) return;
    // Many pages wake up their button when the form is complete.
    await pause(300);
    await this.inPage(wc, send === true ? { do: "send", view, item: fields.at(-1)!.item } : { do: "click", view, item: send });
    await this.settle();
  }

  getState(): BrowserState {
    const wc = this.activeWebContents();
    const rawUrl = wc && !wc.isDestroyed() ? wc.getURL() : "";
    const effectiveUrl = rawUrl && !rawUrl.startsWith("data:text/html") ? rawUrl : this.currentUrl;
    const canGoBack = wc && !wc.isDestroyed()
      ? (wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack())
      : false;
    const canGoForward = wc && !wc.isDestroyed()
      ? (wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward())
      : false;
    return {
      url: effectiveUrl,
      title: (wc && !wc.isDestroyed() ? wc.getTitle() : "") || this.currentTitle,
      canGoBack,
      canGoForward,
      isLoading: this.isLoading,
      favicon: this.currentFavicon,
      attached: this.attached,
    };
  }

  /** Fetches the site's icon and keeps it as a small data URL. */
  private async loadFavicon(url: string): Promise<void> {
    const wc = this.activeWebContents();
    const doFetch = (target: string) =>
      wc && !wc.isDestroyed()
        ? wc.session.fetch(target, { credentials: "omit", redirect: "manual" })
        : net.fetch(target, { credentials: "omit", redirect: "manual" });
    try {
      let currentUrl = url;
      let res: Response | null = null;
      for (let hop = 0; hop <= 3; hop++) {
        if (!isPublicHttpUrl(currentUrl)) return;
        // A public name can still resolve to a private address. Best effort: Chromium resolves
        // again when fetching, but a name that resolves privately now is not fetched at all.
        const host = new URL(currentUrl).hostname.replace(/^\[|\]$/g, "");
        const addresses = await lookup(host, { all: true }).catch(() => []);
        if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) return;
        res = await doFetch(currentUrl);
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get("location");
          if (!loc || hop === 3) return;
          currentUrl = new URL(loc, currentUrl).href;
          continue;
        }
        break;
      }
      if (!res || !res.ok) return;
      const rawType = (res.headers.get("content-type") ?? "image/png").split(";")[0]!.trim().toLowerCase();
      const allowedTypes = new Set([
        "image/png",
        "image/x-icon",
        "image/vnd.microsoft.icon",
        "image/jpeg",
        "image/webp",
        "image/gif",
      ]);
      if (!allowedTypes.has(rawType)) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.byteLength || buf.byteLength > 96 * 1024) return;
      this.currentFavicon = `data:${rawType};base64,${buf.toString("base64")}`;
      this.notifyState();
    } catch {
      // Offline or a dead icon: the rail shows the monogram instead.
    }
  }

  attach(bounds: BrowserBounds, url?: string): BrowserState {
    if (!this.win || this.win.isDestroyed()) return this.getState();
    this.lastBounds = bounds;
    this.attached = true;

    const targetUrl = normalizeUrl(url || this.currentUrl || "https://www.google.com");
    if (url) this.asked = { url: targetUrl, at: Date.now() };

    // When the renderer uses `<webview>`, `<webview src=...>` handles the initial
    // load; only trigger an explicit navigate if a different URL is requested later.
    if (this.guestWc && !this.guestWc.isDestroyed()) {
      const currentWcUrl = this.guestWc.getURL();
      if (url && currentWcUrl && currentWcUrl !== "about:blank" && targetUrl !== currentWcUrl && targetUrl !== this.currentUrl) {
        void this.navigate(targetUrl);
      }
      return this.getState();
    }

    this.currentUrl = targetUrl;
    return this.getState();
  }

  detach(): void {
    if (!this.attached) return;
    if (this.win && !this.win.isDestroyed() && this.view) {
      try {
        this.view.setVisible(false);
        this.view.setBounds({ x: -10000, y: -10000, width: 0, height: 0 });
        this.win.contentView.removeChildView(this.view);
      } catch {
        // Ignore
      }
    }
    this.attached = false;
    try {
      getAppState()?.webMeter.flush();
    } catch {
      /* best effort */
    }
  }

  setBounds(bounds: BrowserBounds): void {
    this.lastBounds = bounds;
    if (this.guestWc || !this.view || !this.attached) return;
    this.view.setBounds(this.toDipBounds(bounds));
  }

  async navigate(rawUrl: string): Promise<BrowserState> {
    const url = normalizeUrl(rawUrl, AppConfig.get_search_engine());
    this.currentUrl = url;
    this.asked = { url, at: Date.now() };
    const wc = this.activeWebContents();
    if (!wc) {
      return this.getState();
    }
    if (!isSafeHttpUrl(url)) {
      await wc
        .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorPageHtml(rawUrl, "ERR_DISALLOWED_URL_SCHEME", -301))}`)
        .catch(() => undefined);
      return this.getState();
    }

    if (this.block(wc, url)) return this.getState();
    await wc.loadURL(url).catch((err: any) => {
      if (err?.errno === -3 || String(err?.message || "").includes("ERR_ABORTED")) return;
      console.warn("[browserManager] loadURL warning:", err?.message || err);
    });
    return this.getState();
  }

  action(act: "back" | "forward" | "reload" | "stop"): BrowserState {
    const wc = this.activeWebContents();
    if (wc && !wc.isDestroyed()) {
      const canBack = wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack();
      const canFwd = wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward();
      if (act === "back" && canBack) wc.goBack();
      else if (act === "forward" && canFwd) wc.goForward();
      else if (act === "reload") wc.reload();
      else if (act === "stop") wc.stop();
    }
    return this.getState();
  }

  destroy() {
    if (this.meterTimer) {
      clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    this.detach();
    try {
      getAppState()?.webMeter.flush();
    } catch {
      /* best effort */
    }
    this.guestWc = null;
    if (this.view) {
      try {
        this.view.webContents.close();
      } catch {}
      this.view = null;
    }
    this.currentUrl = "https://www.google.com";
    this.currentTitle = "";
    this.isLoading = false;
  }
}

export const browserManager = new BrowserManager();
