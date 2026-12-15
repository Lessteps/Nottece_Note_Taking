import { beforeEach, describe, expect, it } from "vitest";
import { clearOwnWrites, isOwnSaveEcho, isOwnWriteEcho, markOwnWrite, OWN_WRITE_ECHO_MS } from "./ownWrites.js";

beforeEach(() => clearOwnWrites());

describe("escrituras propias", () => {
  it("reconoce el eco de lo que la app acaba de escribir, varias veces, hasta que caduca", () => {
    markOwnWrite("/vault/Notas/a.md", 1000);
    expect(isOwnWriteEcho("/vault/Notas/a.md", 1100)).toBe(true);
    expect(isOwnWriteEcho("/vault/Notas/a.md", 2500)).toBe(true);
    expect(isOwnWriteEcho("/vault/Notas/a.md", 1000 + OWN_WRITE_ECHO_MS + 1)).toBe(false);
  });

  it("no confunde otros archivos ni rutas equivalentes mal escritas", () => {
    markOwnWrite("/vault/Notas/a.md", 1000);
    expect(isOwnWriteEcho("/vault/Notas/b.md", 1100)).toBe(false);
    expect(isOwnWriteEcho("/vault/Notas/../Notas/a.md", 1100)).toBe(true);
  });
});

describe("own note saves seen by the watcher", () => {
  it("treats a change, or a rename that left the file in place, as the echo of the save", () => {
    markOwnWrite("/vault/Notas/a.md", 1000);
    const exists = () => true;
    expect(isOwnSaveEcho("change", "/vault/Notas/a.md", exists, 1100)).toBe(true);
    // Windows and macOS report the save (temporary file renamed over the note) as "rename".
    expect(isOwnSaveEcho("rename", "/vault/Notas/a.md", exists, 1100)).toBe(true);
  });

  it("still reports an external delete right after a save, and anything not written by the app", () => {
    markOwnWrite("/vault/Notas/a.md", 1000);
    expect(isOwnSaveEcho("rename", "/vault/Notas/a.md", () => false, 1100)).toBe(false);
    expect(isOwnSaveEcho("change", "/vault/Notas/b.md", () => true, 1100)).toBe(false);
    expect(isOwnSaveEcho("change", "/vault/Notas/a.md", () => true, 1000 + OWN_WRITE_ECHO_MS + 1)).toBe(false);
  });
});
