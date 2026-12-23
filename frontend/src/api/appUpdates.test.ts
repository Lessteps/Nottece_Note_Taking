import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppUpdates, updateMode, type Updater } from "./appUpdates.js";

class FakeUpdater extends EventEmitter implements Updater {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  checkForUpdates = vi.fn(async () => undefined as unknown);
  quitAndInstall = vi.fn();
}
let updater: FakeUpdater;
let states: unknown[];
const start = (mode: "auto" | "ask" | "manual" = "auto", mayQuit = async () => true) => {
  updater = new FakeUpdater();
  states = [];
  const released = vi.fn();
  const taken = vi.fn();
  const updates = createAppUpdates({ updater, mode, mayQuit, releaseLock: released, takeLock: taken, onChange: (s) => states.push(s) });
  return { updates, released, taken };
};
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("how this copy of the app can update", () => {
  const base = { packaged: true, platform: "linux", env: {}, packageType: "" };
  it.each([
    ["none", { packaged: false, env: { APPIMAGE: "/a" } }],
    ["auto", { env: { APPIMAGE: "/a.AppImage" } }],
    ["ask", { packageType: "deb" }],
    ["none", {}],
    ["auto", { platform: "win32" }],
    ["manual", { platform: "win32", env: { PORTABLE_EXECUTABLE_DIR: "C:\\x" } }],
    ["none", { platform: "darwin" }],
  ])("%s: %j", (mode, over) => {
    expect(updateMode({ ...base, ...over } as Parameters<typeof updateMode>[0])).toBe(mode);
  });
});

it("looks for an update shortly after opening and then every six hours, also after a failure", async () => {
  const { updates } = start();
  updater.checkForUpdates.mockRejectedValueOnce(new Error("offline"));
  updates.start();
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(updates.state()).toEqual({ status: "none" });
  await vi.advanceTimersByTimeAsync(6 * 3_600_000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
});

it("stops looking once one is ready", async () => {
  const { updates } = start();
  updates.start();
  await vi.advanceTimersByTimeAsync(15_000);
  updater.emit("update-downloaded", { version: "0.3.0" });
  await vi.advanceTimersByTimeAsync(24 * 3_600_000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(states).toEqual([{ status: "ready", version: "0.3.0", needsPassword: false }]);
});

it.each([
  ["auto", true, true],
  ["ask", true, false], // it needs the password: never by surprise when closing
  ["manual", false, false],
] as const)("%s: downloads by itself %s, installs on quit %s", (mode, download, onQuit) => {
  start(mode);
  expect([updater.autoDownload, updater.autoInstallOnAppQuit]).toEqual([download, onQuit]);
});

it("a copy that cannot replace itself only says there is a new version", () => {
  const { updates } = start("manual");
  updater.emit("update-available", { version: "0.3.0" });
  expect(updates.state()).toEqual({ status: "manual", version: "0.3.0" });
});

it("installs only after every window saved its edits", async () => {
  let saved = false;
  const { updates, released } = start("auto", async () => saved);
  await expect(updates.install()).resolves.toBe(false); // nothing ready
  updater.emit("update-downloaded", { version: "0.3.0" });
  await expect(updates.install()).resolves.toBe(false);
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  expect(updates.leaving()).toBe(false);
  saved = true;
  await expect(updates.install()).resolves.toBe(true);
  expect(released).toHaveBeenCalledTimes(1);
  expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
  expect(updates.leaving()).toBe(true);
});

it("two clicks install once", async () => {
  const { updates } = start();
  updater.emit("update-downloaded", { version: "0.3.0" });
  expect(await Promise.all([updates.install(), updates.install()])).toEqual([true, false]);
  expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
});

it("if installing fails the app stays open, guards the edits again and offers the download page", async () => {
  const { updates, taken } = start("ask");
  updater.emit("update-downloaded", { version: "0.3.0" });
  updater.quitAndInstall.mockImplementation(() => { updater.emit("error", new Error("password cancelled")); });
  await expect(updates.install()).resolves.toBe(false);
  expect(updates.leaving()).toBe(false);
  expect(taken).toHaveBeenCalledTimes(1); // a second copy must not open on the same vault
  expect(updates.state()).toEqual({ status: "manual", version: "0.3.0" });
});

it("after the password dialog the windows save again: the user could type meanwhile", async () => {
  const { updates } = start("ask");
  updater.emit("update-downloaded", { version: "0.3.0" });
  await expect(updates.install()).resolves.toBe(true);
  expect(updates.leaving()).toBe(false);
});

it("a relaunch asked for another reason does not install at the same time", () => {
  const { updates } = start();
  updates.skipOnQuit();
  expect(updater.autoInstallOnAppQuit).toBe(false);
});

describe("looking for an update by hand", () => {
  it.each([
    ["available", { isUpdateAvailable: true }],
    ["latest", { isUpdateAvailable: false }],
    ["failed", null], // electron-updater answers null when it cannot look
  ])("%s", async (answer, result) => {
    const { updates } = start();
    updater.checkForUpdates.mockResolvedValueOnce(result);
    expect(await updates.checkNow()).toBe(answer);
  });

  it("says it failed without a connection", async () => {
    const { updates } = start();
    updater.checkForUpdates.mockRejectedValueOnce(new Error("offline"));
    expect(await updates.checkNow()).toBe("failed");
  });

  it("does not look again when one is ready", async () => {
    const { updates } = start();
    updater.emit("update-downloaded", { version: "0.3.0" });
    expect(await updates.checkNow()).toBe("available");
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });
});
