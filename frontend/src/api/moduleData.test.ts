import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ExerciseManager } from "../core/exerciseManager.js";
import { HabitManager } from "../core/habitManager.js";
import { NutritionManager } from "../core/nutritionManager.js";
import { AppState } from "./appState.js";
import { isSameData, moduleDataSummary, modulesWithData, moveAll, movesToTrash, trashModuleData } from "./moduleData.js";

let vault: string;
beforeEach(() => { vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-module-data-")); });
afterEach(() => fs.rmSync(vault, { recursive: true, force: true }));

const put = (rel: string, text = "{}") => {
  const file = path.join(vault, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
/** Every file of the vault with its text, by relative path. */
const files = (): Record<string, string> => Object.fromEntries((fs.readdirSync(vault, { recursive: true }) as string[])
  .filter((f) => fs.statSync(path.join(vault, f)).isFile()).sort()
  .map((f) => [f.split(path.sep).join("/"), fs.readFileSync(path.join(vault, f), "utf8")]));
const NOW = new Date(2026, 11, 23, 9, 5, 7);
const TRASH = ".notevault/.papelera/modulos";

it("says what would go: folders, files and size", () => {
  put(".notevault/finanzas/2026/11/2026-11-03.json", "12345");
  put(".notevault/finanzas/ajustes.json", "123");
  expect(moduleDataSummary(new AppState(vault), "finanzas")).toEqual({ vault, items: [{ path: ".notevault/finanzas", files: 2, bytes: 8 }] });
});

it("nothing to ask about when there is no data, or only what the app writes by itself", () => {
  const app = new AppState(vault);
  new ExerciseManager(vault).exercises();
  new NutritionManager(vault).foods();
  new HabitManager(vault).habits();
  for (const id of ["ejercicio", "finanzas", "alimentacion", "proyectos", "metas", "habits", "mentor", "player", "web", "dictado"] as const) expect(moduleDataSummary(app, id)).toBeNull();
});

it.each([
  ["ejercicio", [".notevault/ejercicio/rutinas.json", ".notevault/ejercicio/fotos/a.jpg"]],
  ["finanzas", [".notevault/finanzas/2026/11/2026-11-03.json"]],
  ["alimentacion", [".notevault/alimentacion/perfil.json"]],
  ["proyectos", [".notevault/proyectos/p1/p1.md"]],
  ["metas", [".notevault/metas/g1/goal.md", ".notevault/metas/registro/2026/11/2026-11-03.json"]],
  ["habits", [".notevault/habits/habits_config.json", ".notevault/habits/2026/11/2026-11-03.md"]],
  ["mentor", [".notevault/mentor/plans/p.json", ".notevault/mentor/chats/c.json"]],
  ["player", [".notevault/estudio/fuentes/s1.json", "Inglés/Fuentes/Grabaciones/a.webm"]],
  ["web", [".notevault/web/marcadores.json", ".notevault/web/historial/2026/11/2026-11-03.json"]],
] as const)("%s: moves its data to the trash, whole, and nothing else", (id, own) => {
  const others = [".notevault/tareas/t1.md", ".notevault/estudio/metas/g.json", ".notevault/estudio/errores/e.json", "Inglés/Inglés.resumen.md", "Nota.md",
    ...(["ejercicio", "finanzas", "alimentacion", "proyectos", "metas", "habits", "mentor", "web"] as const).filter((m) => m !== id).map((m) => `.notevault/${m}/x.json`)];
  for (const rel of [...own, ...others]) put(rel, rel);
  const app = new AppState(vault);
  trashModuleData(app, id, NOW);
  expect(files()).toEqual(Object.fromEntries([
    ...others.map((rel) => [rel, rel]),
    ...own.map((rel) => [`${TRASH}/${id}/2026-12-23 09-05-07/${rel}`, rel]),
  ].sort(([a], [b]) => (a! < b! ? -1 : 1))));
  expect(modulesWithData(app)).not.toContain(id);
});

it("moves nothing when the folders are not the ones the user was shown", () => {
  put("Beta/Beta.resumen.md", "---\nsubject: english\n---\n");
  put("Beta/Fuentes/b.md");
  const app = new AppState(vault);
  const shown = moduleDataSummary(app, "player")!;
  expect(shown.items.map((i) => i.path)).toEqual(["Beta/Fuentes"]);
  expect(isSameData(app, "player", { vault, paths: ["Beta/Fuentes"] })).toBe(true);
  put("Alfa/Alfa.resumen.md", "---\nsubject: english\n---\n");
  put("Alfa/Fuentes/a.md");
  expect(isSameData(app, "player", { vault, paths: ["Beta/Fuentes"] })).toBe(false);
  for (const odd of [undefined, null, vault, {}, { vault }, { vault: "/other", paths: ["Alfa/Fuentes"] }, { vault, paths: "Alfa/Fuentes" }]) expect(isSameData(app, "player", odd)).toBe(false);
  expect(isSameData(app, "player", { vault, paths: ["Alfa/Fuentes"] })).toBe(true);
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a folder that cannot be read does not stop the question", () => {
  put(".notevault/finanzas/ajustes.json", "123");
  put(".notevault/finanzas/2026/x.json");
  const locked = path.join(vault, ".notevault/finanzas/2026");
  fs.chmodSync(locked, 0);
  try {
    expect(moduleDataSummary(new AppState(vault), "finanzas")!.items).toEqual([{ path: ".notevault/finanzas", files: 1, bytes: 3 }]);
  } finally {
    fs.chmodSync(locked, 0o755);
  }
});

it("a second time does not mix with what was already in the trash", () => {
  const app = new AppState(vault);
  for (const text of ["first", "second"]) {
    put(".notevault/finanzas/ajustes.json", text);
    trashModuleData(app, "finanzas", NOW);
  }
  expect(Object.values(files()).sort()).toEqual(["first", "second"]);
});

it("if a folder cannot be moved, everything stays where it was", () => {
  put(".notevault/estudio/fuentes/s1.json", "list");
  put("Inglés/Fuentes/a.webm", "audio");
  const before = files();
  const [first] = movesToTrash(new AppState(vault), "player", NOW);
  expect(() => moveAll([first!, () => { throw new Error("EBUSY"); }])).toThrow("EBUSY");
  expect(files()).toEqual(before);
});
