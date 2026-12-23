import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { addDays, todayIso } from "../src/core/dates";
import { GoalManager } from "../src/core/goalManager";
import { expectPaletteGoTo, sandboxEnv, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Metas se reinstala sin perder nada ni interrumpir Vista General, Calendario o Mentor", async () => {
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  const day = todayIso();
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    const open = (name: string) => rail.getByRole("button", { name, exact: true }).click();
    const openCalendar = () => page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
    const card = page.getByRole("article", { name: "Metas", exact: true });
    const section = page.locator("#metas-section");
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    const { assetName } = JSON.parse(readFileSync(join(delivery!, "dist-electron", "goals-catalog.json"), "utf8")) as { assetName: string };
    const install = async () => {
      await open("Tienda");
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
      }, join(delivery!, "modules", assetName));
      await card.getByRole("button", { name: "Importar archivo oficial", exact: true }).click();
      await expect(card.getByText("Activo", { exact: true })).toBeVisible();
    };
    /** Everything that used goals still opens, and says nothing about an error. */
    const checkWithout = async () => {
      await open("Vista General");
      await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
      await expect(section).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Metas", exact: true })).toHaveCount(0);
      await expectPaletteGoTo(page, "Metas", false);
      await expect(call("goals_list")).rejects.toThrow(/método/i);
      await expect(call("mentor_goal_create", {})).rejects.toThrow(/Instala Metas/);
      await expect.poll(async () => (await call("mentor_panels") as { loading: boolean }).loading).toBe(false);
      await expect(call("mentor_panels")).resolves.toMatchObject({ goals: [] });
      await open("Mentor");
      await expect(page.getByRole("main", { name: /^Mentor/ })).toBeVisible();
      await openCalendar();
      await page.getByRole("button", { name: /Auto-planificar metas/ }).click();
      await expect(page.getByRole("button", { name: /Auto-planificar metas/ })).toBeEnabled();
      await expect(page.getByText(/método/i)).toHaveCount(0);
      await expect(page.getByText("Entregar el borrador").filter({ visible: true })).toHaveCount(0);
    };
    await checkWithout();

    await install();
    const goal = await call("goals_create", { name: "Meta QA", in_overview: true, start: day, end: todayIso(addDays(new Date(), 9)) }) as { id: string };
    await call("goals_item_create", goal.id, "Entregar el borrador", "", { due: day, in_calendar: true });
    const file = new GoalManager(vault).goal_path(goal.id);
    const original = readFileSync(file);
    const checkWith = async () => {
      await expectPaletteGoTo(page, "Metas", true);
      await open("Metas");
      await expect(page.getByText("Meta QA", { exact: true }).filter({ visible: true }).first()).toBeVisible();
      await open("Vista General");
      await expect(section.getByText("Meta QA", { exact: true }).first()).toBeVisible();
      await openCalendar();
      await page.getByRole("button", { name: "Agenda", exact: true }).click();
      await expect(page.getByText(/Entregar el borrador/).filter({ visible: true }).first()).toBeVisible();
      await expect(call("mentor_panels")).resolves.toMatchObject({ goals: [expect.objectContaining({ card: expect.objectContaining({ name: "Meta QA" }) })] });
    };
    await checkWith();

    await open("Tienda");
    await uninstallKeepingData(card);
    await expect(card.getByText("No instalado", { exact: true })).toBeVisible();
    expect(existsSync(join(env.NV_E2E_HOME, ".notevault", "module-packages", "metas.pkg"))).toBe(false);
    await checkWithout();
    expect(readFileSync(file)).toEqual(original);

    await install();
    await checkWith();
    expect(readFileSync(file)).toEqual(original);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
