import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
});
