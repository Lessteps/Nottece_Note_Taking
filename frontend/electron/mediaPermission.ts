// What the app's own main window may use of the browser: the camera (receipt scanner), the microphone (English
// recordings) and reading the clipboard. Geolocation, notifications and the rest stay denied, and so does everything
// for the web pages, the modules and the frames inside a page.

/** One device at a time: nothing in the app records picture and sound together. */
export function isAllowedMediaRequest(isMainWindow: boolean, permission: string, mediaTypes?: readonly string[]): boolean {
  return Array.isArray(mediaTypes) && mediaTypes.length === 1 && isAllowedMediaCheck(isMainWindow, permission, mediaTypes[0]);
}

export function isAllowedMediaCheck(isMainWindow: boolean, permission: string, mediaType?: string): boolean {
  return isMainWindow && permission === "media" && (mediaType === "video" || mediaType === "audio");
}

/** «Pegar respuesta» and the like read the clipboard from the app's own window; web pages and modules never may. */
export function isAllowedClipboardRead(isMainWindow: boolean, permission: string): boolean {
  return isMainWindow && permission === "clipboard-read";
}
