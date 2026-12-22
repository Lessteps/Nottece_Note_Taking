// @vitest-environment jsdom
//
// «Temas por área» — selección, filtro por estado, barra de acciones en lote, diálogo de confirmación y cola secuencial.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(window as unknown as { nv: unknown }).nv = { invoke: async () => ({}) };

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { api } from "../../lib/bridge";
import type { PlanTopicRow } from "../../lib/planTopicCatalog";
import { estimateAiCalls, matchesStatus, planBulk } from "../../lib/topicSelection";
import type { AreaTopicRow } from "../../lib/planAreaTopics";
import type { MentorPlan } from "../../lib/types";
import { useApp } from "../../store/app";

vi.mock("./openTopic", () => ({ openTopic: vi.fn(), openTopicNote: vi.fn(), openTopicCanvas: vi.fn() }));
const ui = vi.hoisted(() => ({ askText: vi.fn() }));
vi.mock("../ui", async (orig) => ({ ...(await orig<typeof import("../ui")>()), askText: ui.askText }));
import { PlanAreaTopics } from "./PlanAreaTopics";
import { BulkToolbar } from "./TopicBulk";

const F = (n: string) => `P/4/${n}`;
const topic = (n: string, week: number) => ({ folder: F(n), title: n, targetWeek: week, estMinutes: 30 });
const PLAN = {
  id: "p1",
  subplans: [{ id: "s1", area: "Backend", objective: "", topics: [topic("A", 1), topic("B", 2), topic("C", 3), topic("D", 4)], weeks: [], requiredGoals: [] }],
} as unknown as MentorPlan;
const row = (n: string, over: Partial<PlanTopicRow> = {}): PlanTopicRow => ({
  folder: F(n), title: n, branch: "Backend", inPlan: true, exists: true, topicType: "unknown", theory: true, contract: true, canvas: true,
  manifest: true, skills: 3, exercises: 5, score: 100, complete: true, gaps: 0, ...over,
});
// A completo · B sin mapa y desactualizado · C sin ejercicios · D sin nada (ni nota)
const ROWS = [
  row("A"),
  row("B", { canvas: false, complete: false, outdated: { theory: true } }),
  row("C", { exercises: 0, complete: false }),
  row("D", { theory: false, canvas: false, manifest: false, exercises: 0, complete: false }),
];

let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { await Promise.resolve(); });
const byTest = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid=${id}]`)];
const click = async (id: string) => { await act(async () => { byTest(id)!.click(); }); await flush(); };
const PARTS = ["theory", "map", "practice", "exercises"] as const;
/** Deja marcada SOLO esa pieza (o las piezas dadas) en la barra y pulsa «Regenerar lo marcado». */
const regen = async (...want: Array<(typeof PARTS)[number]>) => {
  for (const p of PARTS) { const el = byTest(`bulk-check-${p}`) as HTMLInputElement; if (el.checked && !want.includes(p) && !el.disabled) await click(`bulk-check-${p}`); }
  for (const p of want) { const el = byTest(`bulk-check-${p}`) as HTMLInputElement; if (!el.checked) await click(`bulk-check-${p}`); }
  await click("bulk-regen");
};
const clickEl = async (el: HTMLElement) => { await act(async () => { el.click(); }); await flush(); };
const rowEl = (n: string) => host.querySelector<HTMLElement>(`[data-testid=area-row][data-folder="${F(n)}"]`)!;
const check = (n: string) => clickEl(rowEl(n).querySelector<HTMLElement>("[data-testid=row-select]")!);
const rows = () => [...host.querySelectorAll("[data-testid=area-row]")].map((r) => r.getAttribute("data-folder")!.replace("P/4/", ""));
const mount = async () => { await act(async () => { root.render(<PlanAreaTopics plan={PLAN} />); }); await flush(); await flush(); };
const job = (folder: string, over: Record<string, unknown> = {}) => ({ id: `j-${folder}`, folder, what: "map", log: ["✓ hecho"], done: true, error: "", finished: 2, total: 2, backup: ".trash/regenerar/x", restored: false, created: [], archived: [], ...over });
const bulk = (id: string) => byTest(id) as HTMLButtonElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.spyOn(api, "mentorPlanTopicCatalog").mockResolvedValue({ loading: false, rows: ROWS });
  vi.spyOn(api, "aiSettings").mockResolvedValue({ config: { is_bridge: false }, providers: [], models: [] } as never);
  vi.spyOn(api, "mentorExecutionReport").mockResolvedValue({ loading: false, report: { planId: "p1", at: "", scope: {}, areas: [], tasks: [], totals: { tasks: 0, required: 0, aiCalls: 0, files: 0, minutes: 0, byKind: {} }, manual: [], aiConfigured: true, maxWeek: 4 }, execution: null, aiConfigured: true } as never);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("Temas por área — selección y filtro", () => {
  it("la barra de acciones se ve siempre: sin selección, desactivada y con la pista", async () => {
    await mount();
    expect(byTest("bulk-bar")).toBeTruthy();
    expect(byTest("bulk-count")!.textContent).toContain("Selecciona temas para regenerar");
    for (const w of ["regen", "missing"]) expect(bulk(`bulk-${w}`).disabled).toBe(true);
  });

  it("una casilla por tema: al marcar, la barra cuenta y activa los botones", async () => {
    await mount();
    await check("B");
    expect(byTest("bulk-count")!.textContent).toBe("1 tema seleccionado");
    expect(bulk("bulk-missing").disabled).toBe(false);
    // Sin categoría, la acción genera lo que falta de los temas elegidos.
    expect(bulk("bulk-regen").disabled).toBe(false);
    expect(bulk("bulk-regen").textContent).toContain("Generar lo que falta");
    await click("bulk-check-theory");
    expect(bulk("bulk-regen").disabled).toBe(false);
    expect(bulk("bulk-regen").textContent).toContain("Regenerar teoría");
    await click("bulk-check-theory");
    await check("C");
    expect(byTest("bulk-count")!.textContent).toBe("2 temas seleccionados");
    await check("B");
    await check("C");
    expect(bulk("bulk-regen").disabled).toBe(true);
  });

  it("la casilla de la cabecera selecciona todo lo visible y vuelve a quitarlo", async () => {
    await mount();
    await click("select-all");
    expect(byTest("bulk-count")!.textContent).toBe("4 temas seleccionados");
    await click("select-all");
    expect(byTest("bulk-count")!.textContent).toContain("Selecciona temas");
  });

  it("no cuenta como completo un tema con piezas desactualizadas", async () => {
    vi.mocked(api.mentorPlanTopicCatalog).mockResolvedValue({ loading: false, rows: [row("A", { outdated: { practica: true } }), ...ROWS.slice(1)] });
    await mount();
    await click("status-filter-complete");
    expect(rows()).not.toContain("A");
  });

  it("el filtro por estado reduce la tabla y «seleccionar todos» solo toma lo visible", async () => {
    await mount();
    expect(byTest("status-filter-noMap")!.textContent).toContain("2");
    await click("status-filter-noMap");
    expect(rows()).toEqual(["B", "D"]);
    await click("select-all");
    expect(byTest("bulk-count")!.textContent).toBe("2 temas seleccionados");
    await click("status-filter-noExercises");
    expect(rows()).toEqual(["C", "D"]); // B ya no se ve, así que ya no cuenta
    expect(byTest("bulk-count")!.textContent).toBe("1 tema seleccionado");
    await click("status-filter-outdated");
    expect(rows()).toEqual(["B"]);
    await click("status-filter-complete");
    expect(rows()).toEqual(["A"]);
    await click("status-filter-noTheory");
    expect(rows()).toEqual(["D"]);
    await click("status-filter-all");
    expect(rows()).toEqual(["A", "B", "C", "D"]);
  });

  it("el menú de selección: todos, solo los que faltan, solo sin ejercicios, solo desactualizados y limpiar", async () => {
    await mount();
    const pick = async (k: string) => { await click("bulk-select-menu"); await click(`sel-${k}`); };
    await pick("missing");
    expect(byTest("bulk-count")!.textContent).toBe("3 temas seleccionados"); // B, C, D
    await pick("noExercises");
    expect(byTest("bulk-count")!.textContent).toBe("2 temas seleccionados"); // C, D
    await pick("outdated");
    expect(byTest("bulk-count")!.textContent).toBe("1 tema seleccionado"); // B
    await pick("all");
    expect(byTest("bulk-count")!.textContent).toBe("4 temas seleccionados");
    await pick("clear");
    expect(byTest("bulk-count")!.textContent).toContain("Selecciona temas");
  });

  it("cada fila tiene sus cuatro acciones rápidas siempre visibles", async () => {
    await mount();
    const quick = [...rowEl("B").querySelectorAll<HTMLButtonElement>("[data-testid=row-quick] button")];
    expect(quick.map((b) => b.getAttribute("aria-label"))).toEqual(["Regenerar teoría de B", "Regenerar mapa de B", "Regenerar práctica de B", "Regenerar ejercicios de B"]);
    expect(quick.every((b) => !b.disabled)).toBe(true);
    // D no tiene nota ni práctica: teoría, mapa y ejercicios no se pueden, con su motivo
    const d = [...rowEl("D").querySelectorAll<HTMLButtonElement>("[data-testid=row-quick] button")];
    expect(d.map((b) => b.disabled)).toEqual([true, true, false, true]);
    expect(d[0]!.title).toContain("no tiene teoría");
  });
});

describe("Temas por área — lote", () => {
  it("el diálogo dice qué se reemplaza, cuántos temas, las llamadas a la IA y la copia en .trash; cancelar no lanza nada", async () => {
    const start = vi.spyOn(api, "studyTopicRegenerate");
    await mount();
    await check("A");
    await check("B");
    await regen("theory");
    const text = byTest("bulk-confirm")!.textContent!;
    expect(byTest("bulk-confirm-lead")!.textContent).toContain("REEMPLAZAR la teoría de 2 temas");
    expect(text).toContain("A");
    expect(byTest("bulk-confirm-calls")!.textContent).toContain("2");
    expect(byTest("bulk-confirm-backup")!.textContent).toContain(".trash/regenerar");
    await click("bulk-confirm-cancel");
    expect(byTest("bulk-confirm")).toBeNull();
    expect(start).not.toHaveBeenCalled();
    // el mapa no usa IA
    await regen("map");
    expect(byTest("bulk-confirm-calls")!.textContent).toContain("No usa la IA");
  });

  it("varias casillas = UN solo lote: «teoría + práctica» pide una tarea con las dos y el diálogo lo dice", async () => {
    vi.spyOn(api, "studyTopicRegenerate");
    await mount();
    await check("A");
    await regen("theory", "practice");
    const lead = byTest("bulk-confirm-lead")!.textContent!;
    expect(lead).toContain("la teoría y la práctica");
    // el mapa se rehace con la teoría: su casilla queda marcada y bloqueada
    expect((byTest("bulk-check-map") as HTMLInputElement).disabled).toBe(true);
  });

  it("los temas que no se pueden regenerar se omiten y se dice por qué", async () => {
    await mount();
    await check("B");
    await check("D");
    await regen("map");
    expect(byTest("bulk-confirm-skipped")!.textContent).toContain("D: Este tema no tiene teoría");
    expect(byTest("bulk-confirm-lead")!.textContent).toContain("de 1 tema");
  });

  it("cola secuencial: un tema a la vez, uno falla y los demás siguen; resumen al final", async () => {
    const order: string[] = [];
    let running = 0;
    let maxParallel = 0;
    vi.spyOn(api, "studyTopicRegenerate").mockImplementation(async (folder, what, confirm) => {
      expect(confirm).toBe(true);
      expect(what).toBe("map");
      order.push(folder);
      running++;
      maxParallel = Math.max(maxParallel, running);
      return { jobId: folder };
    });
    vi.spyOn(api, "studyTopicRegenerateStatus").mockImplementation(async (id) => {
      running--;
      return job(id, id === F("B") ? { error: "el canvas no pasó la verificación" } : {}) as never;
    });
    await mount();
    await click("select-all");
    await regen("map");
    expect(byTest("bulk-confirm-skipped")).toBeTruthy(); // D no tiene nota
    await click("bulk-confirm-run");
    await flush(); await flush(); await flush(); await flush();
    expect(order).toEqual([F("A"), F("B"), F("C")]);
    expect(maxParallel).toBe(1);
    const items = all("bulk-summary-item").map((e) => [e.textContent, e.dataset.state]);
    expect(items).toEqual([["✓ A", "ok"], ["✗ B: el canvas no pasó la verificación", "error"], ["✓ C", "ok"]]);
    expect(byTest("bulk-summary")!.textContent).toContain("2 bien, 1 con error");
    await click("bulk-summary-close");
    expect(byTest("bulk-progress")).toBeNull();
  });

  it("mientras corre muestra «2/3 · tema · mapa…» y se puede detener entre temas: lo pendiente queda sin hacer", async () => {
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    const start = vi.spyOn(api, "studyTopicRegenerate").mockImplementation(async (folder) => ({ jobId: folder }));
    vi.spyOn(api, "studyTopicRegenerateStatus").mockImplementation(async (id) => {
      if (id === F("A")) await gate;
      return job(id) as never;
    });
    await mount();
    await check("A");
    await check("B");
    await check("C");
    await regen("map");
    await click("bulk-confirm-run");
    await flush();
    expect(byTest("bulk-progress-line")!.textContent).toContain("1/3 · A · mapa…");
    expect(bulk("bulk-regen").disabled).toBe(true); // no se lanza otra cola encima
    await click("bulk-stop");
    expect(bulk("bulk-stop").disabled).toBe(true);
    release();
    await flush(); await flush(); await flush(); await flush();
    expect(start).toHaveBeenCalledTimes(1);
    expect(all("bulk-summary-item").map((e) => e.dataset.state)).toEqual(["ok", "cancelled", "cancelled"]);
    expect(byTest("bulk-summary")!.textContent).toContain("2 sin hacer");
  });

  it("si el trabajo ni siquiera arranca (excepción), cuenta como fallo y la cola sigue", async () => {
    vi.spyOn(api, "studyTopicRegenerate").mockImplementation(async (folder) => {
      if (folder === F("A")) throw new Error("Ya hay una regeneración en curso de este tema.");
      return { jobId: folder };
    });
    vi.spyOn(api, "studyTopicRegenerateStatus").mockImplementation(async (id) => job(id) as never);
    await mount();
    await check("A");
    await check("B");
    await regen("map");
    await click("bulk-confirm-run");
    await flush(); await flush(); await flush(); await flush();
    expect(all("bulk-summary-item").map((e) => e.dataset.state)).toEqual(["error", "ok"]);
  });

  it("con la IA en modo puente los botones de regenerar siguen activos (el motor es el agente externo)", async () => {
    vi.mocked(api.aiSettings).mockResolvedValue({ config: { is_bridge: true }, providers: [], models: [] } as never);
    await mount();
    await check("B");
    for (const w of ["theory", "map", "practice", "exercises"]) expect((byTest(`bulk-check-${w}`) as HTMLInputElement).disabled).toBe(false);
    expect(bulk("bulk-regen").title).not.toContain("puente");
    expect((rowEl("B").querySelector("[data-testid=quick-map]") as HTMLButtonElement).disabled).toBe(false);
  });

  it("una acción rápida de fila pasa por el mismo diálogo y la misma cola", async () => {
    const start = vi.spyOn(api, "studyTopicRegenerate").mockResolvedValue({ jobId: "j" });
    vi.spyOn(api, "studyTopicRegenerateStatus").mockResolvedValue(job("x") as never);
    await mount();
    await clickEl(rowEl("C").querySelector<HTMLElement>("[data-testid=quick-practice]")!);
    expect(byTest("bulk-confirm-lead")!.textContent).toContain("la práctica de 1 tema");
    await click("bulk-confirm-run");
    await flush(); await flush(); await flush();
    expect(start).toHaveBeenCalledWith(F("C"), "practice", true, "app");
  });

  it("sin categorías abre la generación para el tema con ejercicios parcialmente faltantes", async () => {
    vi.mocked(api.mentorPlanTopicCatalog).mockResolvedValue({ loading: false, rows: [row("A", { exercises: 5, planExercises: 9 }), ...ROWS.slice(1)] });
    await mount();
    await check("A");
    await click("bulk-regen");
    await flush();
    expect(byTest("batch-missing-review")!.textContent).toContain("A: exercises");
  });

  it("agrupa temas incompletos y desactualizados en una tarea", async () => {
    await mount();
    await check("B");
    await check("C");
    await click("bulk-missing");
    const review = byTest("batch-missing-review")!.textContent!;
    expect(review).toContain("B: theory");
    expect(review).toContain("C: exercises");
    const create = vi.spyOn(api, "studyTopicRegenerateHandoff").mockResolvedValue({ id: "h1", what: "all", status: "waiting", prompt: "prompt", topics: [], ready: { found: 0, expected: 1 }, log: [] } as never);
    await click("batch-missing-create");
    expect(create).toHaveBeenCalledWith([F("B"), F("C")], "all", true, { missingOnly: true, includeRecommended: true, work: [{ folder: F("B"), steps: ["theory"] }, { folder: F("C"), steps: ["exercises"] }] });
    expect(byTest("handoff-regen-prompt")!.textContent).toBe("prompt");
  });

  it("incluye un tema completo por cantidad con práctica desactualizada", async () => {
    vi.mocked(api.mentorPlanTopicCatalog).mockResolvedValue({ loading: false, rows: [row("A", { planExercises: 5, outdated: { practica: true } }), ...ROWS.slice(1)] });
    await mount();
    await check("A");
    await click("bulk-missing");
    expect(byTest("batch-missing-review")!.textContent).toContain("A: practice, exercises");
    expect((byTest("batch-missing-internal") as HTMLButtonElement).disabled).toBe(true);
  });

  it("permite incluir un tema sin ejercicios aunque se marque la estructura como desactualizada", async () => {
    vi.mocked(api.mentorPlanTopicCatalog).mockResolvedValue({ loading: false, rows: [row("A", { exercises: 0, complete: false, practiceMismatch: true }), ...ROWS.slice(1)] });
    await mount();
    await check("A");
    await click("bulk-missing");
    const create = vi.spyOn(api, "studyTopicRegenerateHandoff").mockResolvedValue({ id: "h2", what: "all", status: "waiting", prompt: "prompt", topics: [], ready: { found: 0, expected: 1 }, log: [] } as never);
    await click("batch-missing-create");
    expect(create).toHaveBeenCalledWith([F("A")], "all", true, expect.objectContaining({ work: [{ folder: F("A"), steps: ["exercises"] }] }));
  });

  it("no bloquea temas con ejercicios desactualizados existentes y los incluye para actualizar con replaceExercises", async () => {
    const toast = vi.fn();
    useApp.setState({ toast } as never);
    vi.mocked(api.mentorPlanTopicCatalog).mockResolvedValue({
      loading: false,
      rows: [
        row("A", { exercises: 4, planExercises: 4, complete: false, outdated: { canvas: true, practica: true, exercises: true } }),
        row("B", { theory: false, canvas: false, manifest: false, exercises: 0, complete: false }),
        row("C", { exercises: 2, planExercises: 5, complete: false }),
      ],
    });
    await mount();
    await check("A");
    await check("C");
    await click("bulk-missing");
    const review = byTest("batch-missing-review")!.textContent!;
    expect(review).toContain("A: map, practice, exercises");
    expect(review).not.toContain("requiere revisión antes de crear la tarea");
    expect(review).toContain("actualizará ejercicios desactualizados con respaldo");
    const create = vi.spyOn(api, "studyTopicRegenerateHandoff").mockResolvedValue({ id: "h3", what: "all", status: "waiting", prompt: "prompt-mix", topics: [], ready: { found: 0, expected: 2 }, log: [] } as never);
    await click("batch-missing-create");
    expect(toast).not.toHaveBeenCalledWith("error", expect.anything());
    expect(create).toHaveBeenCalledWith([F("A"), F("C")], "all", true, {
      missingOnly: true,
      includeRecommended: true,
      work: [
        { folder: F("A"), steps: ["map", "practice", "exercises"], replaceExercises: true },
        { folder: F("C"), steps: ["exercises"] },
      ],
    });
    expect(byTest("handoff-regen-prompt")!.textContent).toBe("prompt-mix");
  });

  it("«Generar lo que falta» sin nada pendiente avisa y no abre nada", async () => {
    const toast = vi.fn();
    useApp.setState({ toast } as never);
    await mount();
    await check("A");
    await click("bulk-missing");
    expect(toast).toHaveBeenCalledWith("info", expect.stringContaining("no les falta nada"));
    expect(byTest("exec-scope-topic")).toBeNull();
  });
});

describe("topicSelection (puro)", () => {
  const r = (over: Partial<AreaTopicRow> = {}): AreaTopicRow => ({ folder: "f", title: "t", week: 1, group: "", completed: false, route: "core", exists: true, theory: true, canvas: true, manifest: true, exercises: 2, incomplete: false, ...over });
  it("filtros por estado", () => {
    expect(matchesStatus(r(), "complete")).toBe(true);
    expect(matchesStatus(r({ canvas: false }), "complete")).toBe(false);
    expect(matchesStatus(r({ canvas: false }), "noMap")).toBe(true);
    expect(matchesStatus(r({ manifest: false }), "noPractice")).toBe(true);
    expect(matchesStatus(r({ exercises: 0 }), "noExercises")).toBe(true);
    expect(matchesStatus(r({ theory: false }), "noTheory")).toBe(true);
    expect(matchesStatus(r({ outdated: { theory: true } }), "outdated")).toBe(true);
    expect(matchesStatus(r(), "outdated")).toBe(false);
    expect(matchesStatus(r({ outdated: {} }), "outdated")).toBe(false);
  });
  it("estimación de llamadas: el mapa no usa IA; «todo» suma", () => {
    expect(estimateAiCalls(r(), "map")).toBe(0);
    expect(estimateAiCalls(r(), "theory")).toBe(1);
    expect(estimateAiCalls(r({ planExercises: 8 }), "exercises")).toBe(8);
    expect(estimateAiCalls(r({ planExercises: 8 }), "all")).toBe(10);
  });
  it("planBulk omite fuera de plan e inexistentes (el modo puente ya no omite: queda el agente externo)", () => {
    const p = planBulk([r({ folder: "a" }), r({ folder: "b", route: "skipped" }), r({ folder: "c", exists: false })], "theory", false);
    expect(p.run.map((x) => x.folder)).toEqual(["a"]);
    expect(p.skipped.map((x) => x.row.folder)).toEqual(["b", "c"]);
    expect(planBulk([r()], "theory", true).run).toHaveLength(1);
  });
  it("planBulk detecta temas al día y con onlyOutdated: true solo deja los desactualizados o faltantes", () => {
    const fresh = r({ folder: "a", title: "A" });
    const stale = r({ folder: "b", title: "B", outdated: { theory: true } });
    const full = planBulk([fresh, stale], "theory", false);
    expect(full.upToDate.map((x) => x.folder)).toEqual(["a"]);
    expect(full.aiCalls).toBe(2);
    expect(full.outdatedAiCalls).toBe(1);
    const filtered = planBulk([fresh, stale], "theory", false, { onlyOutdated: true });
    expect(filtered.run.map((x) => x.folder)).toEqual(["b"]);
    expect(filtered.skipped.map((x) => x.row.folder)).toEqual(["a"]);
    expect(filtered.skipped[0]!.reason).toContain("al día");
    expect(filtered.aiCalls).toBe(1);
  });
});

describe("detección interactiva de piezas al día y desactualizadas", () => {
  it("el diálogo de lote avisa qué temas ya están al día y permite omitirlos antes de lanzar el handoff", async () => {
    vi.spyOn(api, "aiSettings").mockResolvedValue({ config: { is_bridge: true }, providers: [], models: [] } as never);
    vi.spyOn(api, "studyRegenEngines").mockResolvedValue({
      mode: "bridge", provider: "bridge_claude", providerLabel: "Claude web", model: "", hasKey: false, isClaude: false, recommended: "handoff",
      engines: [
        { id: "app", label: "Con la app", available: false, reason: "puente", detail: "" },
        { id: "claude", label: "Con Claude", available: false, reason: "puente", detail: "" },
        { id: "handoff", label: "Con Antigravity", available: true, reason: "", detail: "" },
      ],
    });
    const create = vi.spyOn(api, "studyTopicRegenerateHandoff").mockResolvedValue({
      id: "h-fresh", what: "theory", createdAt: "2026-10-23T10:20:30.000Z", task: "P/_handoff/regenerar/h-fresh.md",
      taskAbs: "C:/v/P/_handoff/regenerar/h-fresh.md", resultDir: "P/_handoff/regenerar/h-fresh.resultado", folder: "P/_handoff/regenerar",
      prompt: "Read `h-fresh`", status: "waiting", ready: { found: 0, expected: 1 },
      log: ["Tarea creada: 1 tema(s).", "Omitidos por estar ya al día (1): A."],
      topics: [{ folder: F("B"), title: "B", backup: ".trash/regenerar/x", state: "pending", done: [], problems: [], created: [], restored: false }],
    });
    await mount();
    await check("A");
    await check("B");
    await regen("theory");
    expect(byTest("bulk-freshness-box")!.textContent).toContain("1 tema ya está al día");
    await click("bulk-only-outdated");
    expect(byTest("bulk-confirm-lead")!.textContent).toContain("de 1 tema");
    expect(byTest("bulk-confirm-skipped")!.textContent).toContain("A: Ya está al día");
    await click("bulk-confirm-run");
    await flush();
    expect(create).toHaveBeenCalledWith([F("B")], "theory", true, { onlyOutdated: true });
    expect(byTest("handoff-regen-skipped-fresh")!.textContent).toContain("Omitidos por estar ya al día");
  });

  it("el panel individual muestra «al día» vs «desactualizada» y avisa en el diálogo antes de sobrescribir", async () => {
    await mount();
    await clickEl(rowEl("A").querySelector<HTMLElement>("[data-testid=row-expand]")!);
    await flush();
    expect(byTest("regen-theory")!.textContent).toContain("al día");
    await click("regen-theory-button");
    expect(byTest("regen-already-fresh")!.textContent).toContain("Ya está al día");
    await click("regen-cancel");
    await clickEl(rowEl("A").querySelector<HTMLElement>("[data-testid=row-expand]")!);
    await flush();

    await clickEl(rowEl("B").querySelector<HTMLElement>("[data-testid=row-expand]")!);
    await flush();
    expect(byTest("regen-theory")!.textContent).toContain("desactualizada");
    await click("regen-theory-button");
    expect(byTest("regen-outdated-notice")!.textContent).toContain("Desactualizada");
  });
});

describe("Temas por área — nombres de asignatura", () => {
  const GROUPED = {
    id: "p1",
    subplans: [{ ...PLAN.subplans[0]!, groups: [{ id: "g1", title: "Python" }], topics: PLAN.subplans[0]!.topics.map((t) => ({ ...t, group: "g1" })) }],
  } as unknown as MentorPlan;
  const mountGrouped = async () => { await act(async () => { root.render(<PlanAreaTopics plan={GROUPED} />); }); await flush(); await flush(); };
  beforeEach(() => ui.askText.mockReset());

  it("crear pide el nombre en el diálogo de la app; cancelar no crea nada", async () => {
    const create = vi.spyOn(api, "mentorPlanGroupCreate").mockResolvedValue({} as never);
    await mountGrouped();
    ui.askText.mockResolvedValueOnce(null);
    await click("create-group-btn");
    expect(create).not.toHaveBeenCalled();
    ui.askText.mockResolvedValueOnce("FastAPI");
    await click("create-group-btn");
    expect(create).toHaveBeenCalledWith({ planId: "p1", subplanId: "s1", title: "FastAPI" });
  });

  it("renombrar parte del nombre actual", async () => {
    const rename = vi.spyOn(api, "mentorPlanGroupRename").mockResolvedValue({} as never);
    await mountGrouped();
    if (!host.querySelector('[title="Renombrar la asignatura «Python»"]')) await clickEl([...host.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.startsWith("Python"))!);
    ui.askText.mockResolvedValueOnce("Python avanzado");
    await clickEl(host.querySelector<HTMLElement>('[title="Renombrar la asignatura «Python»"]')!);
    expect(ui.askText.mock.calls[0]![1]).toBe("Python");
    expect(rename).toHaveBeenCalledWith({ planId: "p1", subplanId: "s1", groupId: "g1", title: "Python avanzado" });
  });

  it("mover a una asignatura nueva pide su nombre; cancelar no mueve nada", async () => {
    const onMoveGroup = vi.fn();
    await act(async () => { root.render(<BulkToolbar count={1} busy={false} onAsk={vi.fn()} onGenerateMissing={vi.fn()} onHelper={vi.fn()} groups={[{ id: "g1", title: "Python" }] as never} onMoveGroup={onMoveGroup} />); });
    const pickNew = async () => {
      await click("bulk-move-group-btn");
      await clickEl([...host.querySelectorAll<HTMLElement>("[role=menuitem]")].find((b) => b.textContent?.includes("Crear nueva asignatura"))!);
    };
    ui.askText.mockResolvedValueOnce(null);
    await pickNew();
    expect(onMoveGroup).not.toHaveBeenCalled();
    ui.askText.mockResolvedValueOnce("FastAPI");
    await pickNew();
    expect(onMoveGroup).toHaveBeenCalledWith("__new", "FastAPI");
  });
});
