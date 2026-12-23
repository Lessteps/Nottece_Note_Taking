import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AppState } from "./appState.js";
import { trashModuleData } from "./moduleData.js";
import { deleteTrashed, emptyTrash, readTrash, restoreTrashed } from "./moduleTrash.js";

let vault: string;
let app: AppState;
beforeEach(() => {
  vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-module-trash-"));
  app = new AppState(vault);
});
afterEach(() => fs.rmSync(vault, { recursive: true, force: true }));

const put = (rel: string, text = rel) => {
  const file = path.join(vault, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const files = (): Record<string, string> => Object.fromEntries((fs.readdirSync(vault, { recursive: true }) as string[])
  .filter((f) => fs.statSync(path.join(vault, f)).isFile()).sort()
  .map((f) => [f.split(path.sep).join("/"), fs.readFileSync(path.join(vault, f), "utf8")]));
const at = (seconds: number) => new Date(2026, 11, 23, 9, 5, seconds);
const TRASH = ".notevault/.papelera";
const only = () => readTrash(app).modules[0]!;

it("an empty vault has an empty trash", () => {
  expect(readTrash(app)).toEqual({ vault, modules: [], other: { files: 0, bytes: 0 } });
});

it("lists the data of modules, the newest first, apart from everything else", () => {
  put(".notevault/finanzas/a.json", "12");
  trashModuleData(app, "finanzas", at(1));
  put(".notevault/finanzas/a.json", "123");
  trashModuleData(app, "finanzas", at(2));
  put(`${TRASH}/metas/g1/goal.md`, "1234");
  put(`${TRASH}/modulos/desconocido/x/y.md`, "1");
  expect(readTrash(app)).toEqual({
    vault,
    modules: [
      { id: "finanzas", stamp: "2026-12-23 09-05-02", files: 1, bytes: 3 },
      { id: "finanzas", stamp: "2026-12-23 09-05-01", files: 1, bytes: 2 },
    ],
    other: { files: 2, bytes: 5 },
  });
});

it.each([
  ["ejercicio", [".notevault/ejercicio/fotos/a.jpg"]],
  ["finanzas", [".notevault/finanzas/a.json"]],
  ["alimentacion", [".notevault/alimentacion/perfil.json"]],
  ["proyectos", [".notevault/proyectos/p1/p1.md"]],
  ["metas", [".notevault/metas/g1/goal.md"]],
  ["habits", [".notevault/habits/2026/11/2026-11-03.md"]],
  ["mentor", [".notevault/mentor/plans/p.json"]],
  ["player", [".notevault/estudio/fuentes/s.json", "Inglés/Fuentes/Grabaciones/a.webm"]],
] as const)("%s: restoring undoes the removal, and leaves nothing in the trash", (id, own) => {
  for (const rel of [...own, "Nota.md"]) put(rel);
  const before = files();
  trashModuleData(app, id);
  restoreTrashed(app, id, only().stamp);
  expect(files()).toEqual(before);
  expect(readTrash(app).modules).toEqual([]);
  expect(fs.existsSync(path.join(vault, TRASH, "modulos", id))).toBe(false);
});

it("data written meanwhile goes to the trash, never lost nor mixed", () => {
  put(".notevault/finanzas/a.json", "old");
  trashModuleData(app, "finanzas", at(1));
  put(".notevault/finanzas/a.json", "new");
  put(".notevault/finanzas/b.json", "new too");
  restoreTrashed(app, "finanzas", "2026-12-23 09-05-01", at(2));
  const trash = `${TRASH}/modulos/finanzas/2026-12-23 09-05-02/.notevault/finanzas`;
  expect(files()).toEqual({ ".notevault/finanzas/a.json": "old", [`${trash}/a.json`]: "new", [`${trash}/b.json`]: "new too" });
});

it("a player folder comes back to where it was, also if the English space is another one now", () => {
  put("Beta/Beta.resumen.md", "---\nsubject: english\n---\n");
  put("Beta/Fuentes/b.md");
  trashModuleData(app, "player");
  put("Alfa/Alfa.resumen.md", "---\nsubject: english\n---\n");
  restoreTrashed(app, "player", only().stamp);
  expect(files()["Beta/Fuentes/b.md"]).toBe("Beta/Fuentes/b.md");
});

it("if one folder cannot come back, nothing moves", () => {
  put(".notevault/estudio/fuentes/s.json", "old");
  put("Inglés/Fuentes/a.webm");
  trashModuleData(app, "player");
  put(".notevault/estudio/fuentes/s.json", "new");
  fs.rmSync(path.join(vault, "Inglés"), { recursive: true });
  put("Inglés", "a file in the way");
  const before = files();
  const listed = readTrash(app);
  expect(() => restoreTrashed(app, "player", only().stamp)).toThrow();
  expect(files()).toEqual(before);
  expect(readTrash(app)).toEqual(listed); // no empty copy left by the attempt
});

it.each(["", ".", "..", "../..", "2026-12-23 09-05-09", "../finanzas/2026-12-23 09-05-01"])("refuses what is not in the list: %j", (stamp) => {
  put(".notevault/finanzas/a.json");
  trashModuleData(app, "finanzas", at(1));
  const before = files();
  expect(() => restoreTrashed(app, "finanzas", stamp)).toThrow(/papelera/);
  expect(() => deleteTrashed(app, "finanzas", stamp)).toThrow(/papelera/);
  expect(files()).toEqual(before);
});

it("deletes one copy for good and nothing else", () => {
  put(".notevault/finanzas/a.json", "1");
  trashModuleData(app, "finanzas", at(1));
  put(".notevault/finanzas/a.json", "2");
  trashModuleData(app, "finanzas", at(2));
  put(".notevault/finanzas/a.json", "3");
  deleteTrashed(app, "finanzas", "2026-12-23 09-05-01");
  expect(Object.values(files()).sort()).toEqual(["2", "3"]);
});

it("empties the whole trash and nothing outside it", () => {
  put(".notevault/finanzas/a.json");
  trashModuleData(app, "finanzas");
  put(`${TRASH}/metas/g1/goal.md`);
  put(".notevault/metas/g2/goal.md");
  put("Nota.md");
  emptyTrash(app, 2);
  expect(Object.keys(files())).toEqual([".notevault/metas/g2/goal.md", "Nota.md"]);
});

it("does not empty a trash that is not the one the user was shown", () => {
  put(`${TRASH}/metas/g1/goal.md`);
  put(`${TRASH}/metas/g2/goal.md`);
  expect(() => emptyTrash(app, 1)).toThrow(/cambió/);
  expect(Object.keys(files())).toHaveLength(2);
});

it.each([TRASH, `${TRASH}/modulos`, `${TRASH}/modulos/finanzas`])("deletes nothing when %s is a link to another folder", (rel) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "nv-outside-"));
  const copy = path.join(outside, path.relative(rel, `${TRASH}/modulos/finanzas/2026-12-23 09-05-01`));
  fs.mkdirSync(copy, { recursive: true });
  fs.writeFileSync(path.join(copy, "mine.md"), "mine");
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.symlinkSync(outside, path.join(vault, rel), "junction");
  expect(() => deleteTrashed(app, "finanzas", "2026-12-23 09-05-01")).toThrow(/enlace/);
  if (rel === TRASH) expect(() => emptyTrash(app, 1)).toThrow(/enlace/);
  expect(fs.existsSync(path.join(copy, "mine.md"))).toBe(true);
  fs.rmSync(outside, { recursive: true });
});

it("a link in the trash is removed without touching what it points to", () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "nv-outside-"));
  fs.writeFileSync(path.join(outside, "mine.md"), "mine");
  fs.mkdirSync(path.join(vault, TRASH), { recursive: true });
  fs.symlinkSync(outside, path.join(vault, TRASH, "link"), "junction");
  emptyTrash(app, 1);
  expect(fs.readdirSync(outside)).toEqual(["mine.md"]);
  fs.rmSync(outside, { recursive: true });
});
