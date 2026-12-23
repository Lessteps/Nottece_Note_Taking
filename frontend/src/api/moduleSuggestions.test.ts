import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExerciseManager } from "../core/exerciseManager.js";
import { NutritionManager } from "../core/nutritionManager.js";
import { AppState } from "./appState.js";
import { modulesWithData } from "./moduleData.js";
import { declinedModules, declineModules, skipWelcome, welcomeSkipped } from "./moduleSuggestions.js";

let root: string;
let vault: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-suggest-"));
  vault = path.join(root, "vault");
  fs.mkdirSync(vault);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const put = (rel: string, text = "{}") => {
  const file = path.join(vault, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const found = () => modulesWithData(new AppState(vault));

describe("modules the vault has data for", () => {
  it("none in a new vault, nor when the app only wrote its own defaults", () => {
    expect(found()).toEqual([]);
    new ExerciseManager(vault).exercises();
    new NutritionManager(vault).foods();
    expect(fs.existsSync(path.join(vault, ".notevault/ejercicio/exercises.json"))).toBe(true);
    expect(fs.existsSync(path.join(vault, ".notevault/alimentacion/alimentos.json"))).toBe(true);
    fs.mkdirSync(path.join(vault, ".notevault/finanzas/2026/11"), { recursive: true });
    expect(found()).toEqual([]);
  });

  it.each([
    ["ejercicio", ".notevault/ejercicio/2026/11/2026-11-03.json"],
    ["finanzas", ".notevault/finanzas/2026/11/2026-11-03.json"],
    ["alimentacion", ".notevault/alimentacion/2026/11/2026-11-03.json"],
    ["proyectos", ".notevault/proyectos/p1/p1.md"],
    ["metas", ".notevault/metas/g1/goal.md"],
    ["habits", ".notevault/habits/2026/11/2026-11-03.md"],
    ["mentor", ".notevault/mentor/plans/p.json"],
    ["player", "Inglés/Fuentes/Podcasts/uno.md"],
    ["player", ".notevault/estudio/fuentes/pelicula.json"], // media left outside the vault
  ])("%s, from its own files", (id, rel) => {
    put(rel);
    expect(found()).toEqual([id]);
  });

  it("Ejercicio also when there is only a routine", () => {
    put(".notevault/ejercicio/exercises.json", '[{"id":"e1","name":"Sentadilla"}]');
    expect(found()).toEqual(["ejercicio"]);
  });

  it("follows linked folders, and a link to its own parent does not hang it", () => {
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.mkdirSync(path.join(vault, ".notevault/finanzas"), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(vault, ".notevault/finanzas/2026"), "junction");
    fs.symlinkSync(path.join(vault, ".notevault/finanzas"), path.join(vault, ".notevault/finanzas/loop"), "junction");
    expect(found()).toEqual([]);
    fs.writeFileSync(path.join(elsewhere, "2026-11-03.json"), "{}");
    expect(found()).toEqual(["finanzas"]);
  });

  it("ignores the hidden files that systems and sync tools leave behind", () => {
    put(".notevault/finanzas/.DS_Store", "x");
    expect(found()).toEqual([]);
  });
});

describe("modules the user does not want to be offered again", () => {
  it("remembers them without duplicates, in the app folder and not in the vault", () => {
    const data = path.join(root, "app");
    expect(declinedModules(data)).toEqual([]);
    declineModules(["finanzas"], data);
    declineModules(["finanzas", "player"], data);
    expect(declinedModules(data)).toEqual(["finanzas", "player"]);
    expect(fs.readdirSync(vault)).toEqual([]);
  });

  it("skipping the welcome and declining a module do not overwrite each other", () => {
    expect(welcomeSkipped(root)).toBe(false);
    declineModules(["finanzas"], root);
    skipWelcome(root);
    declineModules(["player"], root);
    expect([welcomeSkipped(root), declinedModules(root)]).toEqual([true, ["finanzas", "player"]]);
  });

  it("a damaged file means nothing was declined", () => {
    fs.writeFileSync(path.join(root, "module-suggestions.json"), "{oops");
    expect(declinedModules(root)).toEqual([]);
    expect(welcomeSkipped(root)).toBe(false);
  });
});
