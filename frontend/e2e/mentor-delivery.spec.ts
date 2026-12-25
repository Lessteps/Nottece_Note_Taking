import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { todayIso } from "../src/core/dates";
import { buildPlan, PlanStore } from "../src/core/mentor/plan";
import { addDays } from "../src/lib/planTime";
import { expectPaletteGoTo, installOfficial, sandboxEnv, storeButton, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Mentor se reinstala sin perder nada, y el estudio, las notas, el Calendario y Metas funcionan sin él", async () => {
  test.setTimeout(120_000);
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  const data = join(vault, ".notevault", "mentor");
  const start = todayIso();
  const end = addDays(start, 30);
  const area = "Programación/4 Backend";
  const put = (rel: string, text: string) => {
    mkdirSync(dirname(join(vault, rel)), { recursive: true });
    writeFileSync(join(vault, rel), text);
  };
  put("Programación/Programación.resumen.md", "---\nsubject: programming\ntitle: Programación\n---\n# Programación\n");
  put(`${area}/4.1 Uno/4.1 Uno.md`, "# Tema uno\n\nTeoría del primer tema.\n");
  put(`${area}/4.1 Uno/4.1 Uno.practica.md`, "---\ntype: practica\nsubject: programming\ntitle: Uno\nskills: [implement]\n---\n# Uno\n");

  const app = await electron.launch({ args: [resolve(process.env.NV_EXERCISE_APP_PATH || delivery!), "--no-sandbox", "--disable-gpu"], env, cwd: env.NV_E2E_HOME }); // away from node_modules, as when it is installed
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    const strip = page.getByRole("complementary", { name: "Acceso panel lateral" });
    const open = (name: string) => rail.getByRole("button", { name, exact: true }).click();
    const card = (name: string) => page.getByRole("article", { name, exact: true });
    const pomodoro = page.getByRole("button", { name: "Pomodoro global", exact: true });
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    const install = (name: string, catalog: string) => installOfficial(app, page, name, catalog);
    /** The database of the SQL exercises comes with the module. */
    const database = () => page.evaluate(async () => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<Record<string, Uint8Array<ArrayBuffer>>> } };
      const { pgliteWasm, initdbWasm, fsBundle } = await nv.invoke("skill_gym_pglite_assets", []);
      await Promise.all([WebAssembly.compile(pgliteWasm!), WebAssembly.compile(initdbWasm!)]);
      return fsBundle!.byteLength;
    });
    const blocks = async () => (Object.values(await call("cal_range", start, end) as Record<string, { source: string }[]>)).flat().filter((o) => o.source === "mentor").length;
    const checkWithout = async () => {
      await expect(rail.getByRole("button", { name: "Mentor", exact: true })).toHaveCount(0);
      await expect(strip.getByRole("button", { name: "Mentor", exact: true })).toHaveCount(0);
      await expect(pomodoro).toHaveCount(0);
      await expectPaletteGoTo(page, "Mentor", false);
      await open("Metas");
      await expect(page.getByRole("button", { name: /Nueva meta/ }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: /Vincular plan/ })).toHaveCount(0);
      await strip.getByRole("button", { name: "Calendario", exact: true }).click();
      await expect(page.getByRole("button", { name: "Agenda", exact: true })).toBeVisible();
      expect(await blocks()).toBe(0);
      await open("Notas");
      await expect(page.getByTestId("route-toggle")).toHaveCount(0);
      for (const method of ["mentor_plan_list", "atomic_scan"]) await expect(call(method)).rejects.toThrow(/método/i);
      // Studying is part of the app.
      await expect(call("study_topic_dashboard")).resolves.toBeDefined();
      await expect(call("skill_gym_events_read")).resolves.toBeDefined();
      await expect(database()).rejects.toThrow(/PGlite/);
      await expect(page.getByText(/método/i)).toHaveCount(0);
    };

    await install("Metas", "goals");
    await checkWithout();
    expect(existsSync(join(data, "plans"))).toBe(false);

    await install("Mentor", "mentor");
    const settings = { start, end, minutesPerDay: 240, studyDays: [1, 2, 3, 4, 5, 6, 7], pace: "intenso" };
    const { plan } = buildPlan([{ area: "Programación", objective: "Backend", topics: ["4.1 Uno", "4.2 Dos"].map((title, i) => ({ folder: `${area}/${title}`, title, estMinutes: 60, targetWeek: i + 1 })) }], {
      ...settings, id: `${start}_${end}`, from: start, name: "Plan QA",
      preconditions: { ...settings, goalIds: [], subjects: ["Programación"], levels: {}, deliverables: "no", freeObjective: "backend" },
    } as never);
    new PlanStore(vault).save({ ...plan, structure: "areas", subplans: plan.subplans.map((s) => ({ ...s, areaId: "backend", area: "Backend", groups: [{ id: "core", title: "Backend", kind: "knowledge" as const, order: 100 }], topics: s.topics.map((t) => ({ ...t, group: "core" })) })) });
    const file = join(data, "plans", `${plan.id}.json`);
    const checkWith = async () => {
      await expectPaletteGoTo(page, "Mentor", true);
      await open("Mentor");
      await expect(page.getByTestId("mentor-plan-selector-btn")).toContainText("Plan QA");
      // The big screens are separate files of the package.
      await page.getByTestId("learning-system-atomic").click();
      await expect(page.getByTestId("atomic-mentor-home")).toBeVisible();
      await page.getByTestId("learning-system-note-canvas").click();
      await expect(page.getByTestId("mentor-plan-selector-btn")).toContainText("Plan QA");
      await expect(pomodoro).toBeVisible();
      await pomodoro.click();
      await expect(page.getByText("Pomodoro", { exact: false }).filter({ visible: true }).first()).toBeVisible();
      await pomodoro.click();
      await strip.getByRole("button", { name: "Asistente IA", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Mensaje para el Mentor", exact: true }).filter({ visible: true }).first()).toBeVisible();
      await strip.getByRole("button", { name: "Asistente IA", exact: true }).click();
      await expect.poll(blocks).toBeGreaterThan(0);
      expect(await database()).toBeGreaterThan(1_000_000);
      await expect(call("atomic_scan", {})).resolves.toBeDefined();
      // The package throws the error class of the app, so its message reaches the user as it is.
      await expect(call("mentor_plan_get", { id: "../x" })).rejects.toThrow(/plan/i);
    };
    await checkWith();
    const saved = readFileSync(file);

    await storeButton(page).click();
    await uninstallKeepingData(card("Mentor"));
    await expect(card("Mentor").getByText("No instalado", { exact: true })).toBeVisible();
    expect(existsSync(join(env.NV_E2E_HOME, ".notevault", "module-packages", "mentor.pkg"))).toBe(false);
    await checkWithout();
    expect(readFileSync(file)).toEqual(saved);
    // A folder renamed meanwhile is followed by the plan.
    await call("rename", area, "4 Servidor");
    expect(readFileSync(file, "utf8")).toContain("Programación/4 Servidor/4.1 Uno");

    await install("Mentor", "mentor");
    await checkWith();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
