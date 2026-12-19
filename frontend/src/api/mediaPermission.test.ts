import { describe, expect, it } from "vitest";
import { isAllowedCameraCheck, isAllowedCameraRequest } from "../../electron/mediaPermission";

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
