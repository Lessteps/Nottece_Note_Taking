import { describe, expect, it } from "vitest";
import { isAllowedCameraCheck, isAllowedCameraRequest, isAllowedClipboardRead } from "../../electron/mediaPermission";

describe("mediaPermission (video-only, main-window scoped)", () => {
  it("allows video-only media requests on the main window", () => {
    expect(isAllowedCameraRequest(true, "media", ["video"])).toBe(true);
    expect(isAllowedCameraCheck(true, "media", "video")).toBe(true);
  });

  it("denies audio, mixed audio+video, missing mediaTypes, other permissions, and foreign webContents", () => {
    expect(isAllowedCameraRequest(true, "media", ["audio"])).toBe(false);
    expect(isAllowedCameraRequest(true, "media", ["video", "audio"])).toBe(false);
    expect(isAllowedCameraRequest(true, "media", [])).toBe(false);
    expect(isAllowedCameraRequest(true, "media", undefined)).toBe(false);
    expect(isAllowedCameraRequest(true, "geolocation", ["video"])).toBe(false);
    expect(isAllowedCameraRequest(true, "notifications", ["video"])).toBe(false);
    expect(isAllowedCameraRequest(false, "media", ["video"])).toBe(false);

    expect(isAllowedCameraCheck(true, "media", "audio")).toBe(false);
    expect(isAllowedCameraCheck(true, "media", undefined)).toBe(false);
    expect(isAllowedCameraCheck(true, "geolocation", "video")).toBe(false);
    expect(isAllowedCameraCheck(false, "media", "video")).toBe(false);
  });
});

describe("clipboard read (main window only)", () => {
  it("lets the app's own window paste, and nothing else", () => {
    expect(isAllowedClipboardRead(true, "clipboard-read")).toBe(true);
    expect(isAllowedClipboardRead(false, "clipboard-read")).toBe(false);
    for (const other of ["geolocation", "notifications", "media", "midi", "deprecated-sync-clipboard-read"]) expect(isAllowedClipboardRead(true, other)).toBe(false);
  });
});
