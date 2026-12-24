// Pure URL rules shared by every app window. No Electron import, so they are unit-testable.
import { isIP } from "node:net";
import path from "node:path";

/** True when `filePath` is one of `roots` or lies under it (after resolving `..`). */
export function isFileInside(filePath: string, roots: readonly string[]): boolean {
  const target = path.resolve(filePath);
  return roots.some((root) => {
    const rel = path.relative(path.resolve(root), target);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  });
}

/** Escape text before interpolating into HTML templates. */
export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strict http(s) URL with non-empty hostname. */
export function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

/** True for an IP address (as DNS returns it) that is not loopback, private or link-local. */
export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (!family) return false;
  return isPublicHttpUrl(`http://${family === 6 ? `[${ip}]` : ip}/`);
}

/** True for http(s) URLs targeting non-loopback, non-private, non-link-local hosts. */
export function isPublicHttpUrl(raw: string): boolean {
  if (!isSafeHttpUrl(raw)) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$|\.$/g, "");
    // Names without a dot, and the endings routers give to what is at home, are not of the internet.
    if (!host.includes(".") && !host.includes(":")) return false;
    if (/\.(local|lan|home|internal|intranet|corp|localdomain|home\.arpa)$/.test(host)) return false;
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "::" ||
      host === "::0" ||
      host === "::1" ||
      host === "0:0:0:0:0:0:0:0" ||
      host === "0:0:0:0:0:0:0:1" ||
      host === "0.0.0.0"
    ) {
      return false;
    }
    if (
      /^(fc|fd)[0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^::ffff:/i.test(host) ||
      /^0:0:0:0:0:ffff:/i.test(host) ||
      /^::\d+\.\d+\.\d+\.\d+$/.test(host)
    ) {
      return false;
    }
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const [a, b, c] = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3])];
      if (a === 10 || a === 127 || a === 0 || a >= 224) return false;
      if (a === 100 && b >= 64 && b <= 127) return false;
      if (a === 169 && b === 254) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 0 && c === 0) return false;
      if (a === 192 && b === 168) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Only plain web pages may be handed to the OS browser; never file:, custom protocols or javascript:. */
export function isExternalWebUrl(url: string): boolean {
  return /^https?:/i.test(url);
}

/** True when `url` is the app itself (dev server or a local file), i.e. navigation that may stay in the window. */
export function isAppUrl(url: string, devUrl: string | undefined, indexFileUrl?: string): boolean {
  if (devUrl) {
    try {
      return new URL(url).origin === new URL(devUrl).origin;
    } catch {
      return false;
    }
  }
  if (indexFileUrl) {
    return url === indexFileUrl || (url.startsWith(indexFileUrl) && /^[?#]/.test(url.slice(indexFileUrl.length)));
  }
  return url.startsWith("file://");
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
