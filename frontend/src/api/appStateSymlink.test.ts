import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppState } from "./appState.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A vault with a real folder, plus a sibling folder outside it with a secret. */
function setup() {
  const base = mkdtempSync(join(tmpdir(), "nv-symlink-"));
  roots.push(base);
  const vault = join(base, "vault");
  const outside = join(base, "outside");
  mkdirSync(join(vault, "real"), { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(outside, "secret.md"), "secret");
  writeFileSync(join(vault, "real", "note.md"), "ok");
  symlinkSync(outside, join(vault, "escape"), "junction");
  symlinkSync(join(vault, "real"), join(vault, "alias"), "junction");
  return new AppState(vault);
}

const OUTSIDE = /dentro del vault/;

describe("AppState.resolve and symbolic links", () => {
  it("refuses a path that goes through a link pointing outside the vault", () => {
    const app = setup();
    expect(() => app.resolve("escape/secret.md")).toThrow(OUTSIDE);
  });

  it("refuses the link itself when it points outside", () => {
    expect(() => setup().resolve("escape")).toThrow(OUTSIDE);
  });

  it("refuses creating a new file under a link that points outside", () => {
    expect(() => setup().resolve("escape/new.md", { mustExist: false })).toThrow(OUTSIDE);
  });

  it("still accepts a link that stays inside the vault", () => {
    const app = setup();
    expect(app.resolve("alias/note.md")).toContain("note.md");
  });

  it("still accepts normal existing and not-yet-existing paths", () => {
    const app = setup();
    expect(app.resolve("real/note.md")).toBe(join(app.root, "real", "note.md"));
    expect(app.resolve("real/new/deeper.md", { mustExist: false })).toBe(join(app.root, "real", "new", "deeper.md"));
  });
});
