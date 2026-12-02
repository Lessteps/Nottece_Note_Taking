import { afterEach, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { AppState } from "../../api/appState.js";
import { notesApi } from "../../api/modules/notes.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-move-plan-"));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("sincroniza rutas de temas, semanas y dependencias al renombrar una carpeta", () => {
  const app = new AppState(root);
  const base = path.join(root, "Python", "Tema"); fs.mkdirSync(base, { recursive: true });
  const dir = path.join(root, ".notevault", "mentor", "plans"); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "plan.json");
  fs.writeFileSync(file, JSON.stringify({ custom: "se conserva", subplans: [{ topics: [{ folder: "Python/Tema", title: "Tema", topicProject: { requires: ["Python/Tema/Anterior"] } }, { folder: "Python/Tema extra" }], weeks: [{ topics: ["Python/Tema"] }] }], extraTopics: [{ folder: "Python/Tema" }], practiceCurriculum: { weeks: [{ exercises: [{ topic: "Python/Tema" }], dailyProjects: [{ topic: "Python/Tema" }] }] } }));
  const result = notesApi(app).rename("Python/Tema", "Nuevo");
  expect(result.path).toBe("Python/Nuevo");
  const plan = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(plan.custom).toBe("se conserva");
  expect(plan.subplans[0].topics[0].folder).toBe("Python/Nuevo");
  expect(plan.subplans[0].topics[0].topicProject.requires).toEqual(["Python/Nuevo/Anterior"]);
  expect(plan.subplans[0].topics[1].folder).toBe("Python/Tema extra");
  expect(plan.subplans[0].weeks[0].topics).toEqual(["Python/Nuevo"]);
  expect(plan.extraTopics[0].folder).toBe("Python/Nuevo");
  expect(plan.practiceCurriculum.weeks[0].exercises[0].topic).toBe("Python/Nuevo");
  expect(plan.practiceCurriculum.weeks[0].dailyProjects[0].topic).toBe("Python/Nuevo");
});

it("revierte el traslado si un plan no puede leerse", () => {
  const app = new AppState(root);
  fs.mkdirSync(path.join(root, "Origen", "Tema"), { recursive: true });
  fs.mkdirSync(path.join(root, "Destino"), { recursive: true });
  const dir = path.join(root, ".notevault", "mentor", "plans"); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "plan.json"), "{invalid");
  expect(() => notesApi(app).move("Origen/Tema", "Destino")).toThrow();
  expect(fs.existsSync(path.join(root, "Origen", "Tema"))).toBe(true);
  expect(fs.existsSync(path.join(root, "Destino", "Tema"))).toBe(false);
});
