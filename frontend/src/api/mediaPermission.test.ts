import { describe, expect, it } from "vitest";
import { isAllowedClipboardRead, isAllowedInSecondaryWindow, isAllowedMediaCheck, isAllowedMediaRequest } from "../../electron/mediaPermission";

describe("mediaPermission (camera or microphone, main window only)", () => {
  it.each(["video", "audio"])("allows %s on the main window, and nowhere else", (kind) => {
    expect(isAllowedMediaRequest(true, "media", [kind])).toBe(true);
    expect(isAllowedMediaCheck(true, "media", kind)).toBe(true);
    expect(isAllowedMediaRequest(false, "media", [kind])).toBe(false);
    expect(isAllowedMediaCheck(false, "media", kind)).toBe(false);
  });

  it("denies both at once, missing or unknown mediaTypes, and other permissions", () => {
    expect(isAllowedMediaRequest(true, "media", ["video", "audio"])).toBe(false);
    expect(isAllowedMediaRequest(true, "media", [])).toBe(false);
    expect(isAllowedMediaRequest(true, "media", undefined)).toBe(false);
    expect(isAllowedMediaRequest(true, "geolocation", ["video"])).toBe(false);
    expect(isAllowedMediaRequest(true, "notifications", ["video"])).toBe(false);
    expect(isAllowedMediaRequest(true, "geolocation", ["audio"])).toBe(false);

    expect(isAllowedMediaCheck(true, "media", undefined)).toBe(false);
    expect(isAllowedMediaCheck(true, "media", "unknown")).toBe(false);
    expect(isAllowedMediaCheck(true, "geolocation", "video")).toBe(false);
  });
});

it("the other windows of the app may use the microphone for the chat, and nothing else", () => {
  expect(isAllowedInSecondaryWindow(true, "media", ["audio"])).toBe(true);
  expect(isAllowedInSecondaryWindow(false, "media", ["audio"])).toBe(false);
  for (const types of [["video"], ["audio", "video"], [], [undefined], undefined]) expect(isAllowedInSecondaryWindow(true, "media", types)).toBe(false);
  expect(isAllowedInSecondaryWindow(true, "clipboard-read", ["audio"])).toBe(false);
});

describe("clipboard read (main window only)", () => {
  it("lets the app's own window paste, and nothing else", () => {
    expect(isAllowedClipboardRead(true, "clipboard-read")).toBe(true);
    expect(isAllowedClipboardRead(false, "clipboard-read")).toBe(false);
    for (const other of ["geolocation", "notifications", "media", "midi", "deprecated-sync-clipboard-read"]) expect(isAllowedClipboardRead(true, other)).toBe(false);
  });
});
