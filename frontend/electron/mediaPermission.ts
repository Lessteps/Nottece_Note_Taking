// What the app's own windows may use of the browser: the camera (receipt scanner), the microphone (English
// recordings, voice dictation) and reading the clipboard. The other windows of the app also have the chat, so they get
// the microphone and nothing else. Geolocation, notifications and the rest stay denied, and so does everything
// for the web pages, the modules and the frames inside a page.

/** One device at a time: nothing in the app records picture and sound together. */
export function isAllowedMediaRequest(isMainWindow: boolean, permission: string, mediaTypes?: readonly string[]): boolean {
  return Array.isArray(mediaTypes) && mediaTypes.length === 1 && isAllowedMediaCheck(isMainWindow, permission, mediaTypes[0]);
}

export function isAllowedMediaCheck(isMainWindow: boolean, permission: string, mediaType?: string): boolean {
  return isMainWindow && permission === "media" && (mediaType === "video" || mediaType === "audio");
}

/** The windows that open notes apart. */
export function isAllowedInSecondaryWindow(isSecondaryWindow: boolean, permission: string, mediaTypes?: readonly (string | undefined)[]): boolean {
  return isSecondaryWindow && permission === "media" && mediaTypes?.length === 1 && mediaTypes[0] === "audio";
}

/** «Pegar respuesta» and the like read the clipboard from the app's own window; web pages and modules never may. */
export function isAllowedClipboardRead(isMainWindow: boolean, permission: string): boolean {
  return isMainWindow && permission === "clipboard-read";
}
