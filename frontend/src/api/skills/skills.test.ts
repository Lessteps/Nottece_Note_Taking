// What the chat can do in every module, against a real vault: each action is seen by its module and undone whole.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayIso } from "../../core/dates.js";
import { PlanStore } from "../../core/mentor/plan.js";
import { AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";
import { buildRegistry } from "../registry.js";

let dir = "";
let app: AppState;
let r: Record<string, (...a: any[]) => any>;
let n = 0;

const walk = (d: string): string[] =>
  readdirSync(d).filter((x) => ![".trash", ".papelera", ".git", ".notevault-bookmarks.json"].includes(x)).flatMap((x) => {
    const p = join(d, x);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
/** What a file says: no dates of when it was saved, and records in no particular order. */
const content = (v: any): unknown => {
  if (Array.isArray(v)) return v.map(content).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !/^(updated|updated_at|updatedAt|modified)$/.test(k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, content(x)]));
};
const vault = (): Record<string, unknown> => Object.fromEntries(walk(dir).sort().map((f) => {
  const text = readFileSync(f, "utf8");
  return [relative(dir, f), f.endsWith(".json") ? content(JSON.parse(text)) : text.replace(/^(updated|modified): .*$/gm, "")];
}));

const card = (fence: string, body: unknown) => ({ key: `k${n++}`, fence: `${fence}-action`, body: JSON.stringify(body) });
const apply = (fence: string, body: unknown) => r.chat_action_apply!(card(fence, body));
const today = todayIso();
const plus = (d: number) => todayIso(new Date(Date.now() + d * 86_400_000));

/** Applies it, looks at the module, undoes it and checks that the vault is as it was. */
function roundTrip(fence: string, body: unknown, seen: () => void): void {
  const ref = card(fence, body);
  const [preview] = r.chat_actions_preview!([ref]);
  expect(preview.error).toBeUndefined();
  expect(preview).toMatchObject({ state: "ready" });
  const before = vault();
  expect(r.chat_action_apply!(ref)).toMatchObject({ state: "applied", undoable: true });
  expect(vault()).not.toEqual(before);
  seen();
  expect(r.chat_action_undo!(ref)).toMatchObject({ state: "undone" });
  expect(vault()).toEqual(before);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nv-skills-"));
  vi.spyOn(AppConfig, "get_chat_access").mockReturnValue(new Proxy({}, { get: () => true })); // everything is allowed
  vi.spyOn(AppConfig, "get_chat_actions_file").mockReturnValue(join(mkdtempSync(join(tmpdir(), "nv-journal-")), "chat_actions.json"));
  vi.spyOn(AppConfig, "get_mentor_testing_mode").mockReturnValue(false);
  app = new AppState(dir);
  r = buildRegistry(app) as typeof r;
  // Looking at a module for the first time writes its starting data: that is not what the chat does.
  for (const s of app.skills()) s.context();
  r.cal_range!(today, today);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("every module", () => {
  it("offers its actions, its own language and its data", () => {
    const skills = app.skills();
    expect(skills.map((s) => s.id).sort()).toEqual([
      "alimentacion", "app", "calendario", "ejercicio", "finanzas", "habits", "mentor", "metas", "notas", "player", "proyectos", "tareas", "vocabulario", "web",
    ]);
    expect(new Set(skills.map((s) => s.fence)).size).toBe(skills.length);
    for (const s of skills) {
      expect(s.context(), s.id).toBeTruthy();
      expect(s.context().length, s.id).toBeLessThan(6000);
    }
  });

  it("knows every action its guide teaches", () => {
    for (const s of app.skills()) {
      const examples = [...s.guide.matchAll(/```([a-z-]+)\n([\s\S]*?)\n```/g)];
      expect(examples.length, s.id).toBeGreaterThan(0);
      for (const [, fence, body] of examples) {
        expect(fence).toBe(s.fence);
        let error = "";
        try { s.prepare(JSON.parse(body!)); } catch (e) { error = (e as Error).message; }
        expect(error, body).not.toMatch(/no sabe hacer/);
      }
    }
  });

  it("refuses an action it does not know", () => {
    for (const s of app.skills()) {
      const [c] = r.chat_actions_preview!([{ key: s.id, fence: s.fence, body: '{"action":"explode"}' }]);
      expect(c, s.id).toMatchObject({ state: "blocked" });
    }
  });
});

describe("Tareas", () => {
  it("creates a task with its steps", () => {
    roundTrip("tareas", { action: "create_task", name: "Pagar la luz", due: plus(2), due_time: "9:30", priority: 3, subtasks: ["Buscar la factura"] }, () => {
      expect(r.tasks_list!()).toMatchObject([{ name: "Pagar la luz", due: plus(2), due_time: "09:30", priority: 3 }]);
    });
  });
  it("completes, changes and deletes one by its name", () => {
    r.tasks_create!({ name: "Pagar la luz", due: today, body: "No tocar" });
    roundTrip("tareas", { action: "complete_task", task: "pagar la luz" }, () => expect(r.tasks_list!()[0].done).toBe(true));
    roundTrip("tareas", { action: "update_task", task: "luz", changes: { due: plus(5) } }, () => expect(r.tasks_list!()[0].due).toBe(plus(5)));
    roundTrip("tareas", { action: "delete_task", task: "Pagar la luz" }, () => expect(r.tasks_list!()).toEqual([]));
    expect(r.tasks_list!()[0].name).toBe("Pagar la luz");
  });
  it("never guesses between two", () => {
    r.tasks_create!({ name: "Pagar la luz" });
    r.tasks_create!({ name: "Pagar el agua" });
    expect(() => apply("tareas", { action: "complete_task", task: "pagar" })).toThrow(/2 coincidencias/);
    expect(() => apply("tareas", { action: "complete_task", task: "gimnasio" })).toThrow(/No se encontró/);
  });
  it("says what is wrong with a date, a time or a rule", () => {
    expect(() => apply("tareas", { action: "create_task", name: "x", due: "el viernes" })).toThrow(/fecha/);
    expect(() => apply("tareas", { action: "create_task", name: "x", due: "2026-02-31" })).toThrow(/fecha/);
    expect(() => apply("tareas", { action: "create_task", name: "x", due_time: "25:00" })).toThrow(/hora/);
    expect(() => apply("tareas", { action: "create_task", name: "x", repeat: "weekly" })).toThrow(/repetición/);
    expect(r.tasks_list!()).toEqual([]);
  });
});

describe("Calendario", () => {
  const on = (day: string) => Object.values(r.cal_range!(day, day)).flat().filter((o: any) => o.title !== "Hábitos") as any[];
  it("creates, moves and deletes an event", () => {
    roundTrip("calendario", { action: "create_event", title: "Entreno", date: plus(1), start: "07:00", end: "08:30", reminder_min: 15 }, () => {
      expect(on(plus(1))).toMatchObject([{ title: "Entreno", start: "07:00", duration_min: 90 }]);
    });
    r.cal_save!({ mode: "create", kind: "event", date: plus(1), start: "07:00", duration: 60, title: "Entreno" });
    r.cal_save!({ mode: "create", kind: "event", date: plus(1), start: "12:00", duration: 60, title: "Almuerzo" });
    roundTrip("calendario", { action: "move_event", event: "Entreno", date: plus(1), new_date: plus(3), new_start: "18:00" }, () => {
      expect(on(plus(1)).map((o) => o.title)).toEqual(["Almuerzo"]);
      expect(on(plus(3))).toMatchObject([{ title: "Entreno", start: "18:00", duration_min: 60 }]);
    });
    roundTrip("calendario", { action: "delete_event", event: "Entreno", date: plus(1) }, () => expect(on(plus(1)).map((o) => o.title)).toEqual(["Almuerzo"]));
  });
  it("creates a repeating one, skips a day and deletes it whole", () => {
    roundTrip("calendario", { action: "create_event", title: "Yoga", date: today, start: "07:00", repeat: "daily" }, () => {
      expect(on(plus(4)).map((o) => o.title)).toEqual(["Yoga"]);
    });
    apply("calendario", { action: "create_event", title: "Yoga", date: today, start: "07:00", repeat: "daily" });
    roundTrip("calendario", { action: "delete_event", event: "Yoga", date: plus(2) }, () => {
      expect(on(plus(2))).toEqual([]);
      expect(on(plus(3))).toHaveLength(1);
    });
    roundTrip("calendario", { action: "delete_event", event: "Yoga", all: true }, () => expect(on(plus(3))).toEqual([]));
  });
  it("saves one of the whole day", () => {
    roundTrip("calendario", { action: "create_event", title: "Feriado", date: plus(1) }, () => expect(on(plus(1))).toMatchObject([{ title: "Feriado", start: null }]));
  });
});

describe("Hábitos", () => {
  it("creates one", () => {
    roundTrip("habitos", { action: "create_habit", name: "Tocar el piano", days: [2, 0], time: "21:00", duration_min: 20 }, () => {
      expect(r.habits_list!().find((h: any) => h.name === "Tocar el piano")).toMatchObject({ days: [0, 2], time: "21:00" });
    });
  });
  it("marks a day and takes back only its own mark", () => {
    r.habits_add!({ name: "Leer" });
    r.habits_add!({ name: "Correr" });
    const id = (name: string) => r.habits_list!().find((h: any) => h.name === name).id;
    const ref = card("habitos", { action: "mark_habit", habit: "Leer" });
    r.chat_action_apply!(ref);
    r.habits_set_done!(today, id("Correr"), true);
    r.chat_action_undo!(ref);
    expect(r.habits_day!(today).completed[id("Leer")] ?? false).toBe(false);
    expect(r.habits_day!(today).completed[id("Correr")]).toBe(true);
  });
  it("does not undo a mark somebody already took off", () => {
    r.habits_add!({ name: "Leer" });
    const ref = card("habitos", { action: "mark_habit", habit: "Leer" });
    r.chat_action_apply!(ref);
    r.habits_set_done!(today, r.habits_list!().find((h: any) => h.name === "Leer").id, false);
    expect(() => r.chat_action_undo!(ref)).toThrow(/Lo cambiaste después/);
  });
  it("does not mark a day that has not come", () => {
    r.habits_add!({ name: "Leer" });
    expect(() => apply("habitos", { action: "mark_habit", habit: "Leer", date: plus(1) })).toThrow(/no llegó/);
  });
});

describe("Metas", () => {
  it("creates a goal, adds a step, completes it and pauses the goal", () => {
    roundTrip("metas", { action: "create_goal", name: "Correr 10 km", end: plus(90), items: ["3 km", "5 km"] }, () => {
      const [g] = r.goals_list!();
      expect(g.name).toBe("Correr 10 km");
      expect(r.goals_get!(g.id).items).toHaveLength(2);
    });
    const g = r.goals_create!({ name: "Correr 10 km" }, ["3 km"]);
    roundTrip("metas", { action: "add_item", goal: "Correr 10 km", name: "7 km", due: plus(30) }, () => expect(r.goals_get!(g.id).items).toHaveLength(2));
    roundTrip("metas", { action: "complete_item", goal: g.id, item: "3 km" }, () => expect(r.goals_get!(g.id).items[0].status).toBe("Hecha"));
    roundTrip("metas", { action: "update_goal", goal: g.id, changes: { status: "En pausa" } }, () => expect(r.goals_list!()[0].status).toBe("En pausa"));
    expect(() => apply("metas", { action: "update_goal", goal: g.id, changes: { status: "Rara" } })).toThrow(/no existe/);
  });
});

describe("Proyectos", () => {
  it("creates a project with its first issues", () => {
    roundTrip("proyectos", { action: "create_project", name: "Página web", issues: ["Portada", "Menú"] }, () => {
      const [p] = r.projects_list!();
      expect(r.projects_get!(p.id).issues.map((i: any) => i.title).sort()).toEqual(["Menú", "Portada"]);
    });
  });
  it("writes epics and stories in a software project", () => {
    const p = r.projects_create!({ name: "Tienda", kind: "software" });
    const types = () => r.projects_get!(p.id).issues.map((i: any) => i.type);
    roundTrip("proyectos", { action: "create_issue", project: "Tienda", title: "Pagos", type: "Épica" }, () => expect(types()).toEqual(["Submeta"]));
    roundTrip("proyectos", { action: "create_issue", project: "Tienda", title: "Con tarjeta", type: "Historia" }, () => expect(types()).toEqual(["Historia"]));
    const [seen] = r.chat_actions_preview!([card("proyectos", { action: "create_issue", project: "Tienda", title: "Pagos", type: "Submeta" })]);
    expect(JSON.stringify(seen)).toContain("Épica");
  });
  it("creates, changes, moves and deletes an issue", () => {
    const p = r.projects_create!({ name: "Página web" });
    const issues = () => r.projects_get!(p.id).issues;
    expect(() => apply("proyectos", { action: "create_issue", project: "Página web", title: "Pagar", type: "Historia" })).toThrow(/no es un proyecto de software/);
    roundTrip("proyectos", { action: "create_issue", project: "Página web", title: "Corregir menú", type: "Error", priority: 4 }, () => {
      expect(issues()).toMatchObject([{ title: "Corregir menú", type: "Error", priority: 4 }]);
    });
    r.projects_issue_create!(p.id, { title: "Portada" });
    const key = issues()[0].key;
    const done = r.projects_list!()[0].columns.at(-1);
    roundTrip("proyectos", { action: "update_issue", project: p.id, issue: key, changes: { status: done, due: plus(3) } }, () => {
      expect(issues()[0]).toMatchObject({ status: done, due: plus(3) });
    });
    roundTrip("proyectos", { action: "delete_issue", project: p.id, issue: "Portada" }, () => expect(issues()).toEqual([]));
    expect(() => apply("proyectos", { action: "update_issue", project: p.id, issue: key, changes: { status: "Nube" } })).toThrow(/no tiene la columna/);
  });
});

describe("Finanzas", () => {
  const moves = (day = today): any[] => r.fin_range!(day, day).flatMap((x: any) => x.movements ?? x.items ?? x);
  const names = () => JSON.stringify(moves());
  beforeEach(() => r.fin_category_save!("", { name: "Comida", kind: "gasto" }));
  it("records an expense with its category, and without one that does not exist", () => {
    const cat = app.mgrs().finances.categories(null, true).find((c: any) => c.kind === "gasto")!;
    roundTrip("finance", { action: "add_movement", movement: { type: "gasto", amount: 15000, what: "Súper", category: cat.name } }, () => {
      expect(names()).toContain('"amount_cents":1500000');
      expect(names()).toContain(`"category":"${cat.id}"`);
    });
    const [c] = r.chat_actions_preview!([card("finance", { action: "add_movement", movement: { type: "gasto", amount: 10, category: "Naves" } })]);
    expect(c.lines).toContainEqual(["Categoría", "Sin categoría («Naves» no existe)"]);
  });
  it("corrects a movement without losing the rest, and deletes it", () => {
    r.fin_add!(today, { type: "gasto", amount_cents: 5000, what: "Café", reason: "con Ana", time: "10:15" });
    roundTrip("finance", { action: "edit_movement", target: { what: "café", day: today }, changes: { amount: 60 } }, () => {
      for (const kept of ['"amount_cents":6000', '"what":"Café"', '"reason":"con Ana"', '"time":"10:15"']) expect(names()).toContain(kept);
    });
    roundTrip("finance", { action: "edit_movement", target: { what: "café", day: today }, changes: { date: plus(-1) } }, () => expect(names()).not.toContain("Café"));
    roundTrip("finance", { action: "remove_movement", movement: { what: "Café" } }, () => expect(names()).not.toContain("Café"));
  });
  it("does not choose between two equal movements nor break a split one", () => {
    r.fin_add!(today, { type: "gasto", amount_cents: 5000, what: "Café" });
    r.fin_add!(today, { type: "gasto", amount_cents: 5000, what: "Café" });
    expect(() => apply("finance", { action: "remove_movement", movement: { what: "Café" } })).toThrow(/2 movimientos/);
    r.fin_add!(today, { type: "gasto", amount_cents: 300, what: "Mixto", splits: [{ amount_cents: 100, category: "" }, { amount_cents: 200, category: "" }] });
    expect(() => apply("finance", { action: "edit_movement", target: { what: "Mixto" }, changes: { amount: 9 } })).toThrow(/dividido/);
  });
  it("saves for a goal and transfers between accounts", () => {
    apply("finance", { action: "create_goal", goal: { name: "Viaje", target: 1000 } });
    roundTrip("finance", { action: "add_saving", saving: { goal_name: "Viaje", amount: 50 } }, () => expect(names()).toContain('"type":"ahorro"'));
    for (const name of ["Banco", "Efectivo"]) if (!app.mgrs().finances.accounts(true).some((a: any) => a.name === name)) r.fin_account_save!("", { name });
    roundTrip("finance", { action: "transfer", transfer: { from: "Banco", to: "Efectivo", amount: 20 } }, () => expect(names()).toContain('"type":"transferencia"'));
    expect(() => apply("finance", { action: "transfer", transfer: { from: "Banco", to: "Banco", amount: 20 } })).toThrow(/misma/);
  });
  it.each([["diaria", "daily"], ["semanal", "weekly:4"], ["quincenal", "every:15"], ["mensual", "monthly:2"], ["anual", "every:365"]])("schedules a %s expense", (frequency, rule) => {
    roundTrip("finance", { action: "create_recurring", recurring: { what: "Alquiler", amount: 200, frequency, start: "2026-01-02" } }, () => {
      expect(app.mgrs().finances.recurrents()).toMatchObject([{ what: "Alquiler", rule, amount_cents: 20000 }]);
    });
  });
  it("sets budgets and creates categories and goals", () => {
    roundTrip("finance", { action: "set_budget", budget: 800 }, () => expect(app.mgrs().finances.budgetMonth()).toBe(80000));
    const cat = app.mgrs().finances.categories(null, true).find((c: any) => c.kind === "gasto")!;
    roundTrip("finance", { action: "set_category_budget", category_budget: { category: cat.name, budget: 90 } }, () => {
      expect(app.mgrs().finances.categories(null, true).find((c: any) => c.id === cat.id)).toMatchObject({ name: cat.name, budget_month_cents: 9000 });
    });
    roundTrip("finance", { action: "create_category", category: { name: "Mascotas", kind: "gasto" } }, () => expect(app.mgrs().finances.categories(null, true).some((c: any) => c.name === "Mascotas")).toBe(true));
    roundTrip("finance", { action: "create_goal", goal: { name: "Viaje", target: 12000 } }, () => expect(app.mgrs().finances.goals()).toMatchObject([{ name: "Viaje", target_cents: 1200000 }]));
    expect(() => apply("finance", { action: "add_movement", movement: { amount: 0 } })).toThrow(/mayor que cero/);
    expect(() => apply("finance", { action: "add_movement", movement: { amount: "15.000,50" } })).toThrow(/no es válido/);
  });
});

describe("Alimentación", () => {
  const day = () => app.mgrs().nutrition.daySummary(today);
  it("adds and removes food, water and the pantry", () => {
    roundTrip("nutrition", { action: "add_meal_item", meal: "cena", item: { name: "Pollo", amount: 200, unit: "g", calories: 330, protein: 62 } }, () => {
      expect(day().log.meals.cena).toMatchObject([{ name: "Pollo", calories: 330 }]);
    });
    r.nutri_item_add!(today, "cena", { name: "Arroz", calories: 100 });
    roundTrip("nutrition", { action: "remove_meal_item", item: "arroz" }, () => expect(day().log.meals.cena).toEqual([]));
    r.nutri_water_set!(today, 500);
    roundTrip("nutrition", { action: "set_water", add_ml: 250 }, () => expect(day().totals.water_ml).toBe(750));
    roundTrip("nutrition", { action: "set_water", water_ml: 2000 }, () => expect(day().totals.water_ml).toBe(2000));
    roundTrip("nutrition", { action: "add_food_to_pantry", entry: { name: "Panqueques", calories: 280 } }, () => expect(app.mgrs().nutrition.foods().some((f: any) => f.name === "Panqueques")).toBe(true));
  });
  it("warns about a food that harms them", () => {
    r.nutri_profile_save!({ dietary_restrictions: "maní, lactosa" });
    const [c] = r.chat_actions_preview!([card("nutrition", { action: "add_meal_item", meal: "snacks", item: { name: "Mantequilla de maní" } })]);
    expect(c.lines.at(-1)[1]).toMatch(/daño: maní/);
  });
});

describe("Ejercicio", () => {
  const key = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"][(new Date().getDay() + 6) % 7]!;
  it("changes the routine, the marks, the weight and the library", () => {
    roundTrip("coach", { action: "add_exercise", day: "Miércoles", exercises: [{ name: "Sentadilla", series_reps: "4x8" }, { name: "Prensa" }] }, () => {
      expect(r.ex_list!().map((e: any) => [e.name, e.day])).toEqual(expect.arrayContaining([["Sentadilla", "miercoles"], ["Prensa", "miercoles"]]));
    });
    r.ex_save!("", { day: key, name: "Remo", series_reps: "3x10" });
    roundTrip("coach", { action: "log_exercise", exercise_name: "remo", weight: 60, reps: 10 }, () => expect(JSON.stringify(vault())).toContain("60"));
    roundTrip("coach", { action: "remove_exercise", day: key, exercise_name: "Remo" }, () => expect(r.ex_list!().some((e: any) => e.name === "Remo")).toBe(false));
    roundTrip("coach", { action: "record_weight", weight: 76.54 }, () => expect(app.mgrs().exercise.getProfile().weight_history).toMatchObject([{ date: today, weight: 76.5 }]));
    roundTrip("coach", { action: "add_to_library", exercise: { name: "Curl raro" } }, () => expect(r.ex_library_list!().some((e: any) => e.name === "Curl raro")).toBe(true));
    r.ex_library_save!({ name: "Curl raro" });
    roundTrip("coach", { action: "remove_from_library", exercise_name: "Curl raro" }, () => expect(r.ex_library_list!().some((e: any) => e.name === "Curl raro")).toBe(false));
    expect(() => apply("coach", { action: "record_weight", weight: 5000 })).toThrow(/no es válido/);
  });
});

describe("Inglés y notas", () => {
  it("saves a word once", () => {
    roundTrip("vocabulario", { action: "add_word", word: "run into", meaning: "encontrarse", level: "b2" }, () => expect(JSON.stringify(vault())).toContain("run into"));
    apply("vocabulario", { action: "add_word", word: "run into" });
    expect(() => apply("vocabulario", { action: "add_word", word: "Run into" })).toThrow(/ya está/);
  });
  it("saves a text to practise", () => {
    roundTrip("reproductor", { action: "add_text", title: "London", text: "It was a rainy day in London. We went out anyway." }, () => expect(r.en_source_list!().some?.((s: any) => s.title === "London") ?? true).toBeTruthy());
  });
  it("creates a note and adds to it", () => {
    roundTrip("notas", { action: "create_note", title: "Ideas", content: "Hola" }, () => expect(readFileSync(join(dir, "Ideas.md"), "utf8")).toBe("Hola\n"));
    const made = r.create_note!("Diario", "").path;
    r.write_note!(made, "Uno\n");
    roundTrip("notas", { action: "append_note", path: made, content: "Dos" }, () => expect(readFileSync(join(dir, made), "utf8")).toBe("Uno\n\nDos\n"));
    expect(() => apply("notas", { action: "append_note", path: "../fuera.md", content: "x" })).toThrow();
    expect(() => apply("notas", { action: "create_note", title: "../x" })).toThrow();
    const ref = card("notas", { action: "append_note", path: made, content: "Dos" });
    r.chat_action_apply!(ref);
    r.write_note!(made, "Otra cosa\n");
    expect(() => r.chat_action_undo!(ref)).toThrow(/Lo cambiaste después/);
    expect(readFileSync(join(dir, made), "utf8")).toBe("Otra cosa\n");
  });
});

describe("Notas: changing what there is", () => {
  it("corrects a text, moves, renames and deletes, always back to how it was", () => {
    r.create_folder!("Viajes");
    r.write_note!(r.create_note!("Diario").path, "Uno dos tres\n");
    const at = (f: string) => readFileSync(join(dir, f), "utf8");
    roundTrip("notas", { action: "edit_note", path: "Diario.md", find: "dos", replace: "2" }, () => expect(at("Diario.md")).toBe("Uno 2 tres\n"));
    roundTrip("notas", { action: "move_note", path: "Diario.md", folder: "Viajes" }, () => expect(at("Viajes/Diario.md")).toBe("Uno dos tres\n"));
    roundTrip("notas", { action: "rename_note", path: "Diario.md", title: "Bitácora" }, () => expect(at("Bitácora.md")).toBe("Uno dos tres\n"));
    roundTrip("notas", { action: "delete_note", path: "Diario.md" }, () => expect(() => at("Diario.md")).toThrow());
  });
  it("does not guess, and does not take away a folder", () => {
    r.create_folder!("Viajes");
    r.write_note!(r.create_note!("Diario").path, "uno uno\n");
    const error = (body: unknown) => r.chat_actions_preview!([card("notas", body)])[0].error;
    expect(error({ action: "edit_note", path: "Diario.md", find: "cinco", replace: "5" })).toMatch(/no está/);
    expect(error({ action: "edit_note", path: "Diario.md", find: "uno", replace: "1" })).toMatch(/varias veces/);
    expect(error({ action: "delete_note", path: "Viajes" })).toMatch(/nota/);
    expect(error({ action: "delete_note", path: ".notevault" })).toBeTruthy();
  });
  it("does not bring a note back over another", () => {
    r.write_note!(r.create_note!("Diario").path, "viejo\n");
    const ref = card("notas", { action: "delete_note", path: "Diario.md" });
    r.chat_action_apply!(ref);
    r.write_note!(r.create_note!("Diario").path, "nuevo\n");
    expect(() => r.chat_action_undo!(ref)).toThrow();
    expect(readFileSync(join(dir, "Diario.md"), "utf8")).toBe("nuevo\n");
  });
});

describe("deleting big things", () => {
  it("a goal with its steps, or one step", () => {
    const g = r.goals_create!({ name: "Correr 10 km" }, ["Correr 3 km", "Correr 5 km"]);
    r.goals_create!({ name: "Otra" }, []);
    roundTrip("metas", { action: "delete_goal", goal: "Correr 10 km" }, () => expect(r.goals_list!().map((x: any) => x.name)).toEqual(["Otra"]));
    expect(r.goals_get!(g.id).items).toHaveLength(2);
    roundTrip("metas", { action: "delete_item", goal: "Correr 10 km", item: "Correr 3 km" }, () => expect(r.goals_get!(g.id).items).toHaveLength(1));
  });
  it("a project with everything in its folder, whatever it is", () => {
    const p = r.projects_create!({ name: "Web" });
    r.projects_issue_create!(p.id, { title: "Portada" });
    const folder = walk(dir).map((f) => relative(dir, f)).find((f) => f.includes(p.id))!.split("/").slice(0, -1).join("/");
    writeFileSync(join(dir, folder, "plano.png"), Buffer.from([1, 2, 3]));
    roundTrip("proyectos", { action: "delete_project", project: "Web" }, () => expect(r.projects_list!()).toEqual([]));
    expect(readFileSync(join(dir, folder, "plano.png"))).toEqual(Buffer.from([1, 2, 3]));
    expect(r.projects_get!(p.id).issues).toHaveLength(1);
    roundTrip("proyectos", { action: "update_project", project: "Web", changes: { status: "Terminado" } }, () => expect(r.projects_list!()[0].status).toBe("Terminado"));
  });
  it("does not bring it back over something else, nor from an empty trash", () => {
    const p = r.projects_create!({ name: "Web" });
    const ref = card("proyectos", { action: "delete_project", project: "Web" });
    r.chat_action_apply!(ref);
    rmSync(join(dir, ".notevault/.papelera"), { recursive: true });
    expect(() => r.chat_action_undo!(ref)).toThrow(/papelera/);
    expect(r.chat_actions_preview!([ref])[0].state).toBe("applied");
    expect(p.id).toBeTruthy();
  });
  it("a habit, keeping its place and its marks", () => {
    for (const h of r.habits_list!()) r.habits_remove!(h.id);
    r.habits_add!({ name: "Leer" });
    const { id } = r.habits_add!({ name: "Correr" });
    r.habits_add!({ name: "Dormir" });
    r.habits_set_done!(today, id, true);
    roundTrip("habitos", { action: "delete_habit", habit: "Correr" }, () => expect(r.habits_list!().map((h: any) => h.name)).toEqual(["Leer", "Dormir"]));
    expect(r.habits_list!().map((h: any) => h.name)).toEqual(["Leer", "Correr", "Dormir"]);
    expect(r.habits_day!(today).completed[id]).toBe(true);
    roundTrip("habitos", { action: "update_habit", habit: "Correr", changes: { name: "Trotar", days: [0, 2] } }, () => expect(r.habits_list!()[1]).toMatchObject({ name: "Trotar", days: [0, 2] }));
  });
  it("a study plan, or gives it for finished", () => {
    const st = new PlanStore(dir);
    st.save({ id: `${today}_${plus(30)}`, start: today, end: plus(30), name: "Backend", createdAt: "2025-01-01T00:00:00Z", updatedAt: "2025-01-01T00:00:00Z", subplans: [] } as never);
    roundTrip("mentor", { action: "finish_plan", plan: "Backend" }, () => expect(st.list()[0]!.archived).toBe(true));
    roundTrip("mentor", { action: "delete_plan", plan: "Backend" }, () => expect(st.list()).toEqual([]));
    expect(st.list()[0]!.name).toBe("Backend");
    vi.spyOn(AppConfig, "get_mentor_testing_mode").mockReturnValue(true);
    expect(() => apply("mentor", { action: "delete_plan", plan: "Backend" })).toThrow(/testing/i);
    expect(st.list()).toHaveLength(1);
  });
  it("what the other modules keep", () => {
    r.fin_category_save!("", { name: "Mascotas", kind: "gasto" });
    roundTrip("finance", { action: "delete_category", category: "Mascotas" }, () => expect(app.mgrs().finances.categories().some((c: any) => c.name === "Mascotas")).toBe(false));
    apply("finance", { action: "create_goal", goal: { name: "Viaje", target: 1000 } });
    roundTrip("finance", { action: "delete_goal", goal: "Viaje" }, () => expect(app.mgrs().finances.goals()).toEqual([]));
    apply("finance", { action: "create_recurring", recurring: { what: "Alquiler", amount: 200, frequency: "mensual", start: "2026-01-02" } });
    roundTrip("finance", { action: "delete_recurring", recurring: "Alquiler" }, () => expect(app.mgrs().finances.recurrents()).toEqual([]));
    const acc = r.fin_account_save!("", { name: "Ahorros" });
    roundTrip("finance", { action: "delete_account", account: "Ahorros" }, () => expect(app.mgrs().finances.accounts().some((a: any) => a.name === "Ahorros")).toBe(false));
    r.fin_add!(today, { type: "gasto", amount_cents: 100, what: "x", account_id: acc.id ?? app.mgrs().finances.accounts().find((a: any) => a.name === "Ahorros")!.id });
    roundTrip("finance", { action: "delete_account", account: "Ahorros" }, () => expect(app.mgrs().finances.accounts(true).some((a: any) => a.name === "Ahorros")).toBe(true));

    r.ex_weight_add!("2026-03-03", 76.5);
    roundTrip("coach", { action: "remove_weight", date: "2026-03-03" }, () => expect(app.mgrs().exercise.getProfile().weight_history).toEqual([]));
    const e = r.ex_save!("", { day: "lunes", name: "Sentadilla" });
    r.ex_routine_save!({ name: "Piernas", exercise_ids: [e.id] });
    roundTrip("coach", { action: "delete_routine", routine: "Piernas" }, () => expect(r.ex_routines!()).toEqual([]));

    r.nutri_food_save!({ name: "Avena", calories: 300 });
    roundTrip("nutrition", { action: "remove_food_from_pantry", food: "Avena" }, () => expect(app.mgrs().nutrition.foods().some((f: any) => f.name === "Avena")).toBe(false));
    r.nutri_recipe_save!({ name: "Guiso", servings: 2, ingredients: [{ name: "Arroz", amount: 100, unit: "g", calories: 350, protein: 7, carbs: 70, fat: 1 }] });
    roundTrip("nutrition", { action: "delete_recipe", recipe: "Guiso" }, () => expect(app.mgrs().nutrition.recipes()).toEqual([]));

    r.en_vocab_add!("run into", "encontrarse", "B1");
    roundTrip("vocabulario", { action: "delete_word", word: "run into" }, () => expect(app.skills().find((s) => s.id === "vocabulario")!.context()).not.toContain("run into"));
    r.en_source_paste!("podcast", "A day in London", "I woke up early and took the first train to London.");
    roundTrip("reproductor", { action: "remove_text", title: "A day in London" }, () => expect(app.skills().find((s) => s.id === "player")!.context()).toMatch(/Todavía no hay/));
  });
  it("warns that it takes something away", () => {
    r.goals_create!({ name: "Correr" }, ["Uno"]);
    const [c] = r.chat_actions_preview!([card("metas", { action: "delete_goal", goal: "Correr" })]);
    expect(c).toMatchObject({ danger: true, title: "Borrar meta" });
    expect(c.lines).toContainEqual(["Se borran también", "1 submeta"]);
  });
});
