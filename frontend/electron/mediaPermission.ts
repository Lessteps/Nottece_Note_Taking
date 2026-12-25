// Scoped Electron camera permission guard: allow ONLY video-only "media" requests
// originating from the main application window. Audio/mic, geolocation, notifications,
// and embedded/secondary webContents remain denied by default.

export function isAllowedCameraRequest(
  isMainWindow: boolean,
  permission: string,
  mediaTypes?: readonly string[],
): boolean {
  if (!isMainWindow || permission !== "media") return false;
  if (!Array.isArray(mediaTypes) || mediaTypes.length === 0) return false;
  return mediaTypes.every((t) => t === "video");
}

export function isAllowedCameraCheck(
  isMainWindow: boolean,
  permission: string,
  mediaType?: string,
): boolean {
  if (!isMainWindow || permission !== "media") return false;
  return mediaType === "video";
}

/** «Pegar respuesta» and the like read the clipboard from the app's own window; web pages and modules never may. */
export function isAllowedClipboardRead(isMainWindow: boolean, permission: string): boolean {
  return isMainWindow && permission === "clipboard-read";
}
