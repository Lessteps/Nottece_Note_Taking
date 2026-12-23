import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { todayIso } from "../src/core/dates";
import { FinanceManager } from "../src/core/financeManager";
import { expectPaletteGoTo, sandboxEnv, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Finanzas se quita y vuelve a Vista General sin perder movimientos", async () => {
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  const day = todayIso();
  const launch = () => electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    const finance = rail.getByRole("button", { name: "Finanzas", exact: true });
    const section = page.locator("#finanzas-section");
    const savingReminder = page.getByText(/Ahorro Reserva QA/).filter({ visible: true });
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
    await expect(finance).toHaveCount(0);
    await expect(section).toHaveCount(0);
    await expect(call("fin_add", day, { type: "gasto", amount_cents: 93100 })).rejects.toThrow(/método/i);
    await expectPaletteGoTo(page, "Finanzas", false);

    const manifest = JSON.parse(readFileSync(join(delivery!, "dist-electron", "finance-catalog.json"), "utf8"));
    const official = join(delivery!, "modules", manifest.assetName);
    const installed = join(env.NV_E2E_HOME, ".notevault", "module-packages", "finanzas.pkg");
    const card = page.getByRole("article", { name: "Finanzas", exact: true });
    const manage = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    const close = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Vista General", exact: true }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
    }, official);
    const install = async () => {
      await card.getByRole("button", { name: "Importar archivo oficial" }).click();
      await expect(card.getByText("Activo", { exact: true })).toBeVisible();
      expect(existsSync(installed)).toBe(true);
      await close();
      await expect(section).toBeVisible();
    };
    await manage();
    await expect(card.getByText("No instalado", { exact: true })).toBeVisible();
    await install();
    await expectPaletteGoTo(page, "Finanzas", true);
    const exerciseManifest = JSON.parse(readFileSync(join(delivery!, "dist-electron", "exercise-catalog.json"), "utf8"));
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
    }, join(delivery!, "modules", exerciseManifest.assetName));
    await manage();
    const exercise = page.getByRole("article", { name: "Ejercicio", exact: true });
    await exercise.getByRole("button", { name: "Importar archivo oficial" }).click();
    await expect(exercise.getByText("Activo", { exact: true })).toBeVisible();
    await close();
    await finance.click();
    await expect(page.getByRole("navigation", { name: "Finanzas", exact: true })).toBeVisible();
    await call("fin_add", day, { type: "ingreso", amount_cents: 93100, what: "Movimiento QA Finanzas" });
    const goal = await call("fin_goal_save", "", {
      name: "Reserva QA", target_cents: 200000, suggested_cents: 10000,
      show_in_daily: true, cadence: { mode: "rule", rule: "daily" },
    }) as { id: string };
    const occurrence = { id: `saving:${goal.id}`, source: "finanzas" };
    const calendar = async () => (await call("cal_range", day, day) as Record<string, unknown[]>)[day] ?? [];
    expect(await calendar()).toEqual(expect.arrayContaining([expect.objectContaining(occurrence)]));
    await page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    await expect(savingReminder.first()).toBeVisible();
    const ledger = new FinanceManager(vault).dayPath(new Date());
    const original = readFileSync(ledger);
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(section).toContainText(/931/);

    await manage();
    await uninstallKeepingData(card);
    await expect(card.getByText("No instalado", { exact: true })).toBeVisible();
    await close();
    await expect(section).toHaveCount(0);
    await expect(finance).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
    expect(existsSync(installed)).toBe(false);
    await expectPaletteGoTo(page, "Finanzas", false);
    await expect(call("ex_list")).resolves.toEqual([]);
    await expect(call("fin_recurring_run", day)).rejects.toThrow(/método/i);
    expect(await calendar()).not.toEqual(expect.arrayContaining([expect.objectContaining(occurrence)]));
    await expect(call("cal_set_done", day, occurrence.id, true)).rejects.toThrow(/Finanzas no está disponible/);
    expect(readFileSync(ledger)).toEqual(original);
    await page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
    await expect(savingReminder).toHaveCount(0);
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
    }, official);
    await manage();
    await install();
    await expect(section).toContainText(/931/);
    expect(await calendar()).toEqual(expect.arrayContaining([expect.objectContaining(occurrence)]));
    await page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
    await expect(savingReminder.first()).toBeVisible();
    expect(readFileSync(ledger)).toEqual(original);
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.getByRole("navigation", { name: "Módulos", exact: true })
      .getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.locator("#finanzas-section")).toContainText(/931/);
    expect(readFileSync(ledger)).toEqual(original);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
