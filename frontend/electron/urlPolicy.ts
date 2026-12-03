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
