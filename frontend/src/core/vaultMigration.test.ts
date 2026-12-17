import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VaultManager } from "./vaultManager";

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-migration-")); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function write(rel: string, content: string) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function read(rel: string) {
  return fs.readFileSync(path.join(root, rel), "utf-8");
}

describe("migración al abrir la bóveda", () => {
  it("conserva ambas versiones en una colisión anidada y vuelve a avisar al reabrir", () => {
    const active = ".notevault/tareas/curso.md";
    const backup = ".notevault/.notevault/tareas/curso.md";
    const sibling = ".notevault/.notevault/tareas/otra.md";
    write(active, "versión activa\r\n");
    write(backup, "versión anterior\n");
    write(sibling, "sin colisión\n");

    const vault = new VaultManager(root);
    expect(read(active)).toBe("versión activa\r\n");
    expect(read(backup)).toBe("versión anterior\n");
    expect(read(".notevault/tareas/otra.md")).toBe("sin colisión\n");
    expect(fs.existsSync(path.join(root, sibling))).toBe(false);
    expect(vault.migrationConflicts).toEqual([backup]);
    expect(new VaultManager(root).migrationConflicts).toEqual([backup]);
    expect(read(backup)).toBe("versión anterior\n");
  });

  it("elimina solo los directorios vacíos tras migrar todo su contenido", () => {
    write(".notevault/.notevault/tareas/curso.md", "curso");

    expect(new VaultManager(root).migrationConflicts).toEqual([]);
    expect(read(".notevault/tareas/curso.md")).toBe("curso");
    expect(fs.existsSync(path.join(root, ".notevault/.notevault"))).toBe(false);
  });

  it("conserva una carpeta de origen cuando la ruta de destino es un archivo", () => {
    const kept = ".notevault/.notevault/tareas";
    write(".notevault/tareas", "archivo existente");
    write(`${kept}/curso.md`, "contenido de la carpeta");

    expect(new VaultManager(root).migrationConflicts).toEqual([kept]);
    expect(read(".notevault/tareas")).toBe("archivo existente");
    expect(read(`${kept}/curso.md`)).toBe("contenido de la carpeta");
  });

  it("también informa de colisiones al migrar carpetas antiguas de la raíz", () => {
    write("tareas/curso.md", "anterior");
    write("tareas/otra.md", "sin colisión");
    write(".notevault/tareas/curso.md", "activa");
    write("proyectos/plan.md", "proyecto");

    expect(new VaultManager(root).migrationConflicts).toEqual(["tareas/curso.md"]);
    expect(read("tareas/curso.md")).toBe("anterior");
    expect(read(".notevault/tareas/curso.md")).toBe("activa");
    expect(read(".notevault/tareas/otra.md")).toBe("sin colisión");
    expect(read(".notevault/proyectos/plan.md")).toBe("proyecto");
    expect(fs.existsSync(path.join(root, "proyectos"))).toBe(false);
  });
});
