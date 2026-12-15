import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Note } from "./vaultManager";

describe("Note.save", () => {
  let vault: string;

  beforeEach(() => {
    vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-note-save-"));
  });

  afterEach(() => {
    fs.rmSync(vault, { recursive: true, force: true });
  });

  it.runIf(process.platform !== "win32")("replaces the note through a temporary file and leaves nothing else in the folder", () => {
    const p = path.join(vault, "Idea.md");
    fs.writeFileSync(p, "# Old\n");
    const note = new Note(p, vault);
    expect(note.body).toContain("Old");
    const before = fs.statSync(p).ino;
    note.save("# New\n");
    expect(fs.statSync(p).ino).not.toBe(before);
    expect(note.body).toContain("New");
    expect(fs.readdirSync(vault)).toEqual(["Idea.md"]);
  });
});
