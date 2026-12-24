import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebStore } from "../core/webStore.js";
import { AppState } from "./appState.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("AppState vault lifecycle", () => {
  it("notifies the host after the new vault and service are ready", () => {
    const root = mkdtempSync(join(tmpdir(), "nv-vault-lifecycle-"));
    roots.push(root);
    const first = join(root, "first");
    const second = join(root, "second");
    mkdirSync(first);
    mkdirSync(second);
    const app = new AppState(first);
    const oldService = app.service;
    const opened = vi.fn((vault: string) => {
      expect(vault).toBe(second);
      expect(app.root).toBe(second);
      expect(app.vault.vaultRoot).toBe(second);
      expect(app.service).not.toBe(oldService);
    });
    app.onVaultOpened = opened;

    app.open(second);

    expect(opened).toHaveBeenCalledExactlyOnceWith(second);
  });

  it("counts the time of each vault apart, even if the one before can no longer be written", () => {
    const root = mkdtempSync(join(tmpdir(), "nv-vault-lifecycle-"));
    roots.push(root);
    const [first, second, third] = ["first", "second", "third"].map((name) => join(root, name)) as [string, string, string];
    for (const vault of [first, second, third]) mkdirSync(vault);
    const app = new AppState(first);
    app.webMeter.tick("a.com", 5);
    app.open(second);
    expect(app.webMeter.today()).toEqual({});
    expect(new WebStore(first).usage()).toEqual({ "a.com": 5 });
    app.webMeter.tick("b.com", 5);
    vi.spyOn(app.webMeter, "flush").mockImplementation(() => { throw new Error("EIO"); });
    app.open(third);
    expect(app.webMeter.today()).toEqual({});
  });
});
