// Pure URL rules shared by every app window. No Electron import, so they are unit-testable.

/** Only plain web pages may be handed to the OS browser; never file:, custom protocols or javascript:. */
export function isExternalWebUrl(url: string): boolean {
  return /^https?:/i.test(url);
}

/** True when `url` is the app itself (dev server or a local file), i.e. navigation that may stay in the window. */
export function isAppUrl(url: string, devUrl: string | undefined): boolean {
  return url.startsWith(devUrl ?? "file://");
}

/** The <webview> is third-party content: only web origins (or a blank page) may be its source. */
export function isAllowedWebviewSrc(src: string): boolean {
  return /^(?:https?:|about:blank|data:text\/html)/i.test(src);
}

/** The IPC methods the screen-capture overlay (a page the app generates, not the app UI) may call. */
export const OVERLAY_METHODS: ReadonlySet<string> = new Set(["capture_commit", "capture_cancel"]);

export interface IpcCaller {
  /** URL of the frame that sent the message */
  frameUrl: string;
  /** false for iframes inside the page */
  isTopFrame: boolean;
  /** the sender is the capture overlay window */
  isOverlay: boolean;
  method: string;
}

export interface TrustedOrigins {
  /** dev server origin, when running from `vite` */
  devUrl: string | undefined;
  /** file:// URL of the packaged index.html */
  indexFileUrl: string;
}

/**
 * Who may call the app's IPC. The app UI (its own top frame, never an iframe or another file:// page) may call
 * everything; the capture overlay only its two capture methods. Everything else is refused.
 */
export function isIpcAllowed(caller: IpcCaller, trusted: TrustedOrigins): boolean {
  if (!caller.isTopFrame) return false;
  if (caller.isOverlay) return OVERLAY_METHODS.has(caller.method);
  const { frameUrl } = caller;
  if (trusted.devUrl) {
    const dev = trusted.devUrl.replace(/\/$/, "");
    return frameUrl === dev || (frameUrl.startsWith(dev) && /^[/?#]/.test(frameUrl.slice(dev.length)));
  }
  const index = trusted.indexFileUrl;
  return frameUrl === index || (frameUrl.startsWith(index) && /^[?#]/.test(frameUrl.slice(index.length)));
}
