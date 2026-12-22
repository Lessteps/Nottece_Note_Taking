// Pruebas unitarias de gestión manual de sub-asignaturas/grupos en el plan y reasignación de temas.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppState } from "../appState.js";
import { PlanStore } from "../../core/mentor/plan.js";
import { mentorApi } from "./mentor.js";

let dir: string;
let app: AppState;
let planStore: PlanStore;
const PLAN_ID = "2026-10-06_2026-12-20";

const BASE_PLAN = {
  id: PLAN_ID,
  start: "2026-10-06",
  end: "2026-12-20",
  structure: "areas" as const,
  subplans: [
    {
      id: "frontend",
      area: "Frontend",
      areaId: "frontend",
      objective: "UI",
      groups: [
        { id: "core", title: "Conocimientos de frontend", kind: "knowledge" as const, order: 100 },
        { id: "lang-javascript", title: "Lenguaje: JavaScript", kind: "language" as const, order: 10 },
      ],
      topics: [
        { folder: "Programación/5 Frontend/5.1 The browser", title: "5.1 The browser", estMinutes: 60, group: "core", targetWeek: 1 },
        { folder: "Programación/5 Frontend/5.2 CSS", title: "5.2 CSS", estMinutes: 60, group: "core", targetWeek: 1 },
        { folder: "Programación/2.2 JavaScript/2.2.1 Intro", title: "2.2.1 Intro", estMinutes: 45, group: "lang-javascript", targetWeek: 2 },
      ],
      weeks: [],
      requiredGoals: [],
    },
  ],
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_plan_groups_"));
  app = new AppState(dir);
  planStore = new PlanStore(dir);
  planStore.save(BASE_PLAN as never);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("Gestión de sub-asignaturas y reasignación de temas en el plan", () => {
  it("crea las carpetas de los temas añadidos en la rama indicada y actualiza el plan", () => {
    const parent = path.join(dir, "Programación", "2.1 Python");
    fs.mkdirSync(parent, { recursive: true });
    const api = mentorApi(app, vi.fn());
    const result = api.mentor_plan_subject_add_topics({ planId: PLAN_ID, subplanId: "frontend", groupId: "lang-javascript", createFolders: true, topics: [{ title: "Introducción", folder: "Programación/2.1 Python/Introducción" }] });
    expect(result.added).toBe(1);
    expect(fs.statSync(path.join(parent, "Introducción")).isDirectory()).toBe(true);
    expect(planStore.load(PLAN_ID)!.subplans[0]!.topics.some((t) => t.folder === "Programación/2.1 Python/Introducción")).toBe(true);
  });

  it("rechaza rutas inválidas sin crear carpetas ni guardar un plan parcial", () => {
    const parent = path.join(dir, "Programación", "2.1 Python");
    fs.mkdirSync(parent, { recursive: true });
    const api = mentorApi(app, vi.fn());
    expect(() => api.mentor_plan_subject_add_topics({ planId: PLAN_ID, subplanId: "frontend", groupId: "lang-javascript", createFolders: true, topics: [{ title: "Válido", folder: "Programación/2.1 Python/Válido" }, { title: "Inseguro", folder: "../fuera" }] })).toThrow();
    expect(fs.existsSync(path.join(parent, "Válido"))).toBe(false);
    expect(planStore.load(PLAN_ID)!.subplans[0]!.topics.some((t) => t.title === "Válido")).toBe(false);
  });
  it("guarda el orden editado y conserva los temas de otras asignaturas", () => {
    const api = mentorApi(app, vi.fn());
    api.mentor_plan_topic_update({ planId: PLAN_ID, subplanId: "frontend", folder: "Programación/5 Frontend/5.2 CSS", move: "up" });
    const topics = planStore.load(PLAN_ID)!.subplans[0]!.topics;
    expect(topics.map((t) => t.title)).toEqual(["5.2 CSS", "5.1 The browser", "2.2.1 Intro"]);
    expect(topics[0]!.targetWeek).toBe(1);
  });

  it("permite guardar un plan revisado antes de la metodología y conserva ambos", () => {
    const api = mentorApi(app, vi.fn());
    const scope = { planId: PLAN_ID, subplanId: "frontend", groupId: "core" };
    expect(api.mentor_scope_review({ ...scope, planReview: "Plan desde cero" }).planReview).toBe("Plan desde cero");
    const saved = api.mentor_scope_review({ ...scope, methodology: "Ejercicios y proyectos" });
    expect(saved).toMatchObject({ planReview: "Plan desde cero", methodology: "Ejercicios y proyectos" });
  });

  it("guarda una copia de una revisión dañada antes de reemplazarla", () => {
    const api = mentorApi(app, vi.fn());
    const scope = { planId: PLAN_ID, subplanId: "frontend", groupId: "core" };
    api.mentor_scope_review({ ...scope, methodology: "Original" });
    const dir = path.join(app.root, ".notevault", "mentor", "scope-reviews", PLAN_ID);
    const name = fs.readdirSync(dir)[0]!;
    const damaged = fs.readFileSync(path.join(dir, name), "utf8").slice(0, -2);
    fs.writeFileSync(path.join(dir, name), damaged);
    api.mentor_scope_review({ ...scope, planReview: "Plan nuevo" });
    const copy = fs.readdirSync(dir).find((f) => f.startsWith(`${name}.corrupt-`));
    expect(fs.readFileSync(path.join(dir, copy!), "utf8")).toBe(damaged);
  });

  it("al guardar planReview reorganiza los temas existentes e inserta temas aún no creados en el plan", () => {
    const api = mentorApi(app, vi.fn());
    const scope = { planId: PLAN_ID, subplanId: "frontend", groupId: "core" };
    const review = [
      "- **5.2 CSS** — `Programación/5 Frontend/5.2 CSS`",
      "- **5.1 The browser** — `Programación/5 Frontend/5.1 The browser`",
      "- **5.3 Accesibilidad desde cero** — `Programación/5 Frontend/5.3 Accesibilidad desde cero`",
    ].join("\n");
    const res = api.mentor_scope_review({ ...scope, planReview: review });
    expect(res.applied?.changed).toBe(true);
    expect(res.applied?.added).toEqual(["Programación/5 Frontend/5.3 Accesibilidad desde cero"]);
    const loaded = planStore.load(PLAN_ID)!;
    const coreTopics = loaded.subplans[0]!.topics.filter((t) => t.group === "core");
    expect(coreTopics.map((t) => t.title)).toEqual(["5.2 CSS", "5.1 The browser", "5.3 Accesibilidad desde cero"]);
    expect(fs.existsSync(path.join(dir, "Programación", "5 Frontend", "5.3 Accesibilidad desde cero"))).toBe(false);
  });
  it("crea una nueva sub-asignatura / grupo en el subplan", () => {
    const api = mentorApi(app, vi.fn());
    const r = api.mentor_plan_group_create({
      planId: PLAN_ID,
      subplanId: "frontend",
      title: "HTML y Semántica",
    });
    expect(r.group).toMatchObject({
      title: "HTML y Semántica",
      id: "html-y-semantica",
      kind: "knowledge",
    });
    const loaded = planStore.load(PLAN_ID)!;
    const sub = loaded.subplans.find((s) => s.id === "frontend")!;
    expect(sub.groups?.some((g) => g.id === "html-y-semantica")).toBe(true);
  });

  it("mueve temas individualmente o en lote a otra sub-asignatura", () => {
    const api = mentorApi(app, vi.fn());
    // Mover 5.2 CSS a un nuevo grupo "CSS"
    const r = api.mentor_plan_topics_move_group({
      planId: PLAN_ID,
      subplanId: "frontend",
      folders: ["Programación/5 Frontend/5.2 CSS"],
      newGroupTitle: "CSS",
    });
    expect(r.changed).toBe(1);
    expect(r.targetGroupId).toBe("css");

    const loaded = planStore.load(PLAN_ID)!;
    const sub = loaded.subplans.find((s) => s.id === "frontend")!;
    expect(sub.groups?.some((g) => g.id === "css" && g.title === "CSS")).toBe(true);
    const cssTopic = sub.topics.find((t) => t.folder === "Programación/5 Frontend/5.2 CSS")!;
    expect(cssTopic.group).toBe("css");
    // El otro tema sigue en core
    expect(sub.topics.find((t) => t.folder === "Programación/5 Frontend/5.1 The browser")!.group).toBe("core");
  });

  it("renombra una sub-asignatura", () => {
    const api = mentorApi(app, vi.fn());
    const r = api.mentor_plan_group_rename({
      planId: PLAN_ID,
      subplanId: "frontend",
      groupId: "core",
      title: "Fundamentos Web",
    });
    expect(r.group.title).toBe("Fundamentos Web");
    const loaded = planStore.load(PLAN_ID)!;
    const sub = loaded.subplans.find((s) => s.id === "frontend")!;
    expect(sub.groups?.find((g) => g.id === "core")?.title).toBe("Fundamentos Web");
  });

  it("elimina una sub-asignatura y reubica sus temas al grupo de respaldo", () => {
    const api = mentorApi(app, vi.fn());
    // Primero crear un grupo "Testing" y mover un tema allí
    api.mentor_plan_topics_move_group({
      planId: PLAN_ID,
      subplanId: "frontend",
      folders: ["Programación/5 Frontend/5.1 The browser"],
      newGroupTitle: "Testing",
    });

    let loaded = planStore.load(PLAN_ID)!;
    let sub = loaded.subplans.find((s) => s.id === "frontend")!;
    expect(sub.topics.find((t) => t.folder === "Programación/5 Frontend/5.1 The browser")!.group).toBe("testing");

    // Ahora eliminar "testing"
    const del = api.mentor_plan_group_delete({
      planId: PLAN_ID,
      subplanId: "frontend",
      groupId: "testing",
      fallbackGroupId: "core",
    });
    expect(del.moved).toBe(1);

    loaded = planStore.load(PLAN_ID)!;
    sub = loaded.subplans.find((s) => s.id === "frontend")!;
    expect(sub.groups?.some((g) => g.id === "testing")).toBe(false);
    expect(sub.topics.find((t) => t.folder === "Programación/5 Frontend/5.1 The browser")!.group).toBe("core");
  });

  it("ruta rápida IA: mentor_plan_ai_inspect y mentor_plan_ai_patch simulan y aplican parches atómicos con temas sin crear", () => {
    const api = mentorApi(app, vi.fn());
    const inspected = api.mentor_plan_ai_inspect({ planId: PLAN_ID, subplanId: "frontend", groupId: "core" });
    // BASE_PLAN tiene core (order 100) antes que lang-javascript (order 10): el verificador lo detecta al instante.
    expect(inspected.verification.ok).toBe(false);
    expect(inspected.brief.areas[0]!.groups[0]!.topics).toHaveLength(2);

    const ops = [
      { op: "add" as const, subplanId: "frontend", groupId: "core", folder: "Programación/5 Frontend/5.0 Intro desde cero", atStart: true },
      { op: "redistributeWeeks" as const, subplanId: "frontend", clearPinned: true },
    ];
    const dry = api.mentor_plan_ai_patch({ planId: PLAN_ID, ops, dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.changed).toBe(true);
    expect(planStore.load(PLAN_ID)!.subplans[0]!.topics).toHaveLength(3); // no escribió en dryRun

    const applied = api.mentor_plan_ai_patch({ planId: PLAN_ID, label: "Añadir intro", ops });
    expect(applied.changed).toBe(true);
    expect(applied.added).toEqual(["Programación/5 Frontend/5.0 Intro desde cero"]);
    expect(applied.verification.ok).toBe(true);
    expect(planStore.load(PLAN_ID)!.subplans[0]!.topics.some((t) => t.folder === "Programación/5 Frontend/5.0 Intro desde cero")).toBe(true);
  });
});
