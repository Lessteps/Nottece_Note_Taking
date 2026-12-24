// What the chat can find out in every module, about any date, against a real vault.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askFence } from "../../core/assistantSkill.js";
import { todayIso } from "../../core/dates.js";
import { AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";
import { buildRegistry } from "../registry.js";

let dir = "";
let app: AppState;
let r: Record<string, (...a: any[]) => any>;
const ask = async (id: string, query: Record<string, unknown> = {}): Promise<string> => app.skills().find((s) => s.id === id)!.ask!(query);
const plus = (d: number) => todayIso(new Date(Date.now() + d * 86_400_000));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nv-ask-"));
  vi.spyOn(AppConfig, "get_chat_access").mockReturnValue(new Proxy({}, { get: () => true })); // everything is allowed
  vi.spyOn(AppConfig, "get_mentor_testing_mode").mockReturnValue(false);
  app = new AppState(dir);
  r = buildRegistry(app) as typeof r;
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const MODULES = ["alimentacion", "calendario", "ejercicio", "finanzas", "habits", "mentor", "metas", "notas", "player", "proyectos", "tareas", "vocabulario", "web"];

describe("every module", () => {
  it.each(MODULES)("%s answers what its guide teaches, also with nothing saved", async (id) => {
    const s = app.skills().find((x) => x.id === id)!;
    const examples = [...s.asks!.matchAll(/```([a-z-]+)\n([\s\S]*?)\n```/g)];
    expect(examples.length).toBeGreaterThan(0);
    for (const [, fence, body] of examples) {
      expect(fence).toBe(askFence(s));
      const query = JSON.parse(body!);
      // The names of the examples are not in an empty vault.
      try { expect(await s.ask!(query)).toBeTruthy(); } catch (e) { expect((e as Error).message, body).toMatch(/No se encontró|No hay/); }
    }
  });
  it.each(["alimentacion", "calendario", "ejercicio", "finanzas", "habits", "mentor", "metas", "proyectos", "tareas"])("%s understands dates and says when it does not", async (id) => {
    expect(await ask(id, { from: "2025-01-01", to: "2025-01-31" })).toBeTruthy();
    await expect((async () => ask(id, { from: "marzo" }))()).rejects.toThrow(/fecha/);
    await expect((async () => ask(id, { from: "2025-02-01", to: "2025-01-01" }))()).rejects.toThrow(/después/);
  });
});

describe("Finanzas", () => {
  beforeEach(() => {
    const { id } = r.fin_category_save!("", { name: "Comida", kind: "gasto" });
    const casa = r.fin_category_save!("", { name: "Hogar", kind: "gasto" }).id;
    r.fin_add!("2026-03-02", { type: "gasto", amount_cents: 10000, what: "Súper", category: id });
    r.fin_add!("2026-03-30", { type: "gasto", amount_cents: 2550, what: "Café", category: id });
    r.fin_add!("2026-03-10", { type: "ingreso", amount_cents: 90000, what: "Sueldo" });
    r.fin_add!("2026-03-12", { type: "gasto", amount_cents: 3000, what: "Mixto", splits: [{ amount_cents: 1000, category: id }, { amount_cents: 2000, category: casa }] });
    r.fin_add!("2026-04-01", { type: "gasto", amount_cents: 7700, what: "Súper", category: id });
  });
  it("adds up a month exactly", async () => {
    const text = await ask("finanzas", { from: "2026-03-01", to: "2026-03-31" });
    expect(text).toMatch(/4 movimientos/);
    expect(text).toMatch(/gastos (?:\$ )?155[.,]50/);
    expect(text).toMatch(/ingresos (?:\$ )?900/);
    expect(text).toMatch(/Comida (?:\$ )?135[.,]50/);
    expect(text).toMatch(/Hogar (?:\$ )?20/);
    expect(text).not.toContain("2026-04-01");
  });
  it("changes a movement of another day by its id alone", async () => {
    const id = /\[(mv[^\]]+)\] 2026-03-30/.exec(await ask("finanzas", { text: "café" }))![1];
    vi.spyOn(AppConfig, "get_chat_actions_file").mockReturnValue(join(dir, "journal.json"));
    r.chat_action_apply!({ key: "k", fence: "finance-action", body: JSON.stringify({ action: "remove_movement", movement: { movement_id: id } }) });
    expect(await ask("finanzas", { text: "café" })).toMatch(/No hay movimientos/);
  });
  it("finds by category, text and type, and compares months", async () => {
    expect(await ask("finanzas", { from: "2026-03-01", to: "2026-03-31", category: "comida" })).toMatch(/En Comida: gastos (?:\$ )?135[.,]50/);
    const all = await ask("finanzas", { text: "super", from: "2026-01-01", to: "2026-12-31" });
    expect(all).toMatch(/2 movimientos/);
    expect(all).toMatch(/2026-03: .*100/);
    expect(all).toMatch(/2026-04: .*77/);
    expect(await ask("finanzas", { type: "ingreso", from: "2026-03-01", to: "2026-03-31" })).toMatch(/1 movimiento\b/);
    await expect((async () => ask("finanzas", { category: "Naves" }))()).rejects.toThrow(/No se encontró/);
  });
});

describe("the other modules", () => {
  it("Alimentación: any day, averages and what was eaten", async () => {
    r.nutri_item_add!("2026-03-02", "cena", { name: "Pollo", calories: 300, protein: 60 });
    r.nutri_item_add!("2026-03-04", "cena", { name: "Arroz", calories: 500 });
    r.nutri_water_set!("2026-03-04", 1500);
    const text = await ask("alimentacion", { from: "2026-03-01", to: "2026-03-31" });
    expect(text).toMatch(/2 días con registros/);
    expect(text).toMatch(/400 kcal/);
    expect(await ask("alimentacion", { from: "2026-03-01", to: "2026-03-31", text: "pollo" })).toMatch(/2026-03-02.*Pollo/s);
    expect(await ask("alimentacion", { from: "2026-03-01", to: "2026-03-31", text: "pollo" })).not.toContain("Arroz");
  });

  it("Hábitos: how many times in a period", async () => {
    const { id } = r.habits_add!({ name: "Leer" });
    for (const d of ["2026-03-01", "2026-03-02", "2026-03-05"]) r.habits_set_done!(d, id, true);
    expect(await ask("habits", { from: "2026-03-01", to: "2026-03-10" })).toMatch(/Leer: 3 de 10 días \(30 %\)/);
    expect(await ask("habits", { from: "2026-03-01", to: "2026-03-10", habit: "leer" })).toMatch(/2026-03-01, 2026-03-02, 2026-03-05/);
  });

  it("Ejercicio: what was done and lifted, and the body", async () => {
    const e = r.ex_save!("", { day: "lunes", name: "Sentadilla" });
    r.ex_mark!("2026-03-02", e.id, true, 60, 8);
    r.ex_weight_add!("2026-03-03", 76.5);
    const text = await ask("ejercicio", { from: "2026-03-01", to: "2026-03-31" });
    expect(text).toMatch(/1 día entrenado/);
    expect(text).toMatch(/2026-03-02: Sentadilla/);
    expect(text).toMatch(/60 kg/);
    expect(text).toMatch(/76[.,]5 kg/);
    expect(await ask("ejercicio", { exercise: "press", from: "2026-03-01", to: "2026-03-31" })).not.toContain("Sentadilla");
  });

  it("Metas: also the finished ones, step by step", async () => {
    const g = r.goals_create!({ name: "Correr 10 km", description: "Antes del verano" }, ["Correr 3 km", "Correr 5 km"]);
    r.goals_update!(g.id, { status: "Completada" });
    expect(await ask("metas")).toMatch(/Correr 10 km.*Completada/);
    const one = await ask("metas", { goal: "correr 10 km" });
    expect(one).toMatch(/Antes del verano/);
    expect(one).toMatch(/Correr 5 km/);
  });

  it("Proyectos: every issue of a project, and by its text", async () => {
    const p = r.projects_create!({ name: "Web" });
    r.projects_issue_create!(p.id, { title: "Corregir menú", description: "Se cierra solo en el móvil" });
    r.projects_update!(p.id, { status: "Terminado" });
    expect(await ask("proyectos")).toMatch(/Web.*Terminado/);
    expect(await ask("proyectos", { project: "web" })).toMatch(/Corregir menú.*Se cierra solo/s);
    expect(await ask("proyectos", { text: "movil" })).toMatch(/Corregir menú/);
  });

  it("Tareas: also the done ones", async () => {
    const t = r.tasks_create!({ name: "Pagar la luz", due: "2026-03-05" });
    r.tasks_update!(t.id, { status: "Completado" });
    r.tasks_create!({ name: "Comprar pan", body: "integral" });
    expect(await ask("tareas", { status: "hechas" })).toMatch(/Pagar la luz/);
    expect(await ask("tareas", { status: "pendientes" })).not.toMatch(/Pagar la luz/);
    expect(await ask("tareas", { text: "INTEGRAL" })).toMatch(/Comprar pan/);
    expect(await ask("tareas", { from: "2026-03-01", to: "2026-03-31" })).not.toMatch(/Comprar pan/);
  });

  it("Calendario: the past and far ahead, in periods longer than its screen", async () => {
    r.cal_save!({ mode: "create", kind: "event", title: "Dentista", date: "2026-01-20", start: "10:00", duration: 60, description: "Llevar estudios" });
    expect(await ask("calendario", { from: "2026-01-01", to: "2026-06-30" })).toMatch(/2026-01-20 10:00 Dentista/);
    expect(await ask("calendario", { from: "2026-01-01", to: "2026-06-30", text: "dentista" })).toMatch(/1 evento/);
    r.tasks_create!({ name: "Tarea privada", due: "2026-01-21" });
    expect(await ask("calendario", { from: "2026-01-01", to: "2026-01-31" })).not.toContain("Tarea privada");
  });

  it("Vocabulario: words with their meaning", async () => {
    r.en_vocab_add!("run into", "encontrarse", "B1");
    r.en_vocab_add!("borrow", "pedir prestado", "A2");
    expect(await ask("vocabulario", { text: "encontrar" })).toMatch(/run into.*encontrarse/);
    expect(await ask("vocabulario", { level: "a2" })).not.toMatch(/run into/);
  });

  it("Reproductor: reads a text it has", async () => {
    r.en_source_paste!("podcast", "A day in London", "I woke up early and took the first train to London.");
    expect(await ask("player")).toMatch(/A day in London/);
    expect(await ask("player", { title: "a day in london" })).toMatch(/took the first train/);
  });

  it("Mentor: every plan, its topics and the time studied", async () => {
    mkdirSync(join(dir, ".notevault/mentor"), { recursive: true });
    const { PlanStore } = await import("../../core/mentor/plan.js");
    const st = new PlanStore(dir);
    st.save({
      id: "2025-01-01_2025-03-31", start: "2025-01-01", end: "2025-03-31", name: "Backend 2025", createdAt: "2025-01-01T00:00:00Z", updatedAt: "2025-01-01T00:00:00Z",
      subplans: [{ id: "s1", area: "Backend", objective: "", weeks: [], requiredGoals: [], topics: [
        { folder: "Backend/HTTP", title: "HTTP", targetWeek: 1, estMinutes: 60, completedAt: "2025-01-10" }, { folder: "Backend/SQL", title: "SQL", targetWeek: 2, estMinutes: 60 },
      ] }],
    } as never);
    const [plan] = st.list();
    r.mentor_timelog_add!({ id: plan!.id, areaKey: (await import("../../lib/planCoverage.js")).areaKeyOf(plan!.subplans[0]!), date: "2025-01-10", minutes: 45, kind: "manual", note: "Repasé verbos" });
    expect(await ask("mentor")).toMatch(/Backend 2025.*terminado/);
    const one = await ask("mentor", { plan: "Backend 2025", from: "2025-01-01", to: "2025-03-31" });
    expect(one).toMatch(/HTTP.*2025-01-10/);
    expect(one).toMatch(/SQL/);
    expect(one).toMatch(/45 min/);
    expect(one).toMatch(/Repasé verbos/);
  });

  it("answers fast and short with years of data", async () => {
    writeFileSync(join(dir, "x.md"), "x");
    for (let i = 0; i < 400; i++) r.fin_add!(plus(-i), { type: "gasto", amount_cents: 100 + i, what: `Gasto ${i}` });
    const text = await ask("finanzas", {});
    expect(text).toMatch(/400 movimientos/);
    expect(text).toMatch(/se muestran/);
    expect(text.length).toBeLessThan(16_000);
  });
});

describe("Notas", () => {
  beforeEach(() => {
    r.create_folder!("Cocina");
    r.create_folder!("Viajes");
    r.write_note!(r.create_note!("Pan casero", "Cocina").path, "---\ntags: [receta]\n---\n# Pan\n\nHarina y agua.\nDejar reposar la masa: 12 horas.\n");
    r.write_note!(r.create_note!("Japón 2027", "Viajes").path, "Vuelos en abril.\n");
    r.write_note!(r.create_note!("Diario").path, "Hoy hice PIZZA con la massa de ayer.\n");
  });
  it("finds in every note, without minding accents or capitals", async () => {
    expect(await ask("notas", { text: "japon" })).toMatch(/Viajes\/Japón 2027\.md/);
    const text = await ask("notas", { text: "REPOSAR masa" });
    expect(text).toMatch(/Cocina\/Pan casero\.md.*12 horas/s);
    expect(text).not.toContain("Diario");
    expect(await ask("notas", { text: "submarino" })).toMatch(/No hay notas/);
    expect(await ask("notas", { text: "tag:receta" })).toMatch(/Pan casero/);
  });
  it("reads one, by its path or its title, and a long one in parts", async () => {
    expect(await ask("notas", { note: "Cocina/Pan casero.md" })).toMatch(/Harina y agua/);
    expect(await ask("notas", { note: "japón 2027" })).toMatch(/Vuelos en abril/);
    r.write_note!("Diario.md", `${"a ".repeat(9_000)}EL FINAL`);
    const first = await ask("notas", { note: "Diario" });
    expect(first).toMatch(/parte 1 de 2/);
    expect(first).not.toContain("EL FINAL");
    expect(await ask("notas", { note: "Diario", part: 2 })).toMatch(/EL FINAL/);
  });
  it("lists a folder, and what changed last", async () => {
    expect(await ask("notas", { folder: "Cocina" })).toMatch(/Cocina\/Pan casero\.md/);
    expect(await ask("notas", { folder: "Cocina" })).not.toContain("Diario");
    expect(await ask("notas", {})).toMatch(/Diario\.md/);
  });
  it("never leaves the vault nor looks at what the app keeps", async () => {
    mkdirSync(join(dir, ".notevault/finanzas"), { recursive: true });
    writeFileSync(join(dir, ".notevault/finanzas/x.md"), "secreto del banco");
    for (const note of ["../x.md", "/etc/passwd", ".notevault/finanzas/x.md"]) await expect((async () => ask("notas", { note }))()).rejects.toThrow();
    expect(await ask("notas", { text: "secreto del banco" })).toMatch(/No hay notas/);
  });
});
