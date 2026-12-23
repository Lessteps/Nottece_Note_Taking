import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { todayIso, weekday } from "../src/core/dates";
import { WEEKDAY_KEYS } from "../src/core/vaultFormat";
import { expectPaletteGoTo, sandboxEnv, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Hábitos se reinstala sin perder nada, y Vista General, Calendario, Metas y Ejercicio funcionan sin él", async () => {
  const env = sandboxEnv();
  const data = join(env.NV_E2E_HOME, "NoteVault", ".notevault");
  const day = todayIso();
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    const open = (name: string) => rail.getByRole("button", { name, exact: true }).click();
    const openCalendar = () => page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
    const card = (name: string) => page.getByRole("article", { name, exact: true });
    const section = page.locator("#habits-section");
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    const install = async (name: string, catalog: string) => {
      const { assetName } = JSON.parse(readFileSync(join(delivery!, "dist-electron", `${catalog}-catalog.json`), "utf8")) as { assetName: string };
      await open("Tienda");
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
      }, join(delivery!, "modules", assetName));
      await card(name).getByRole("button", { name: "Importar archivo oficial", exact: true }).click();
      await expect(card(name).getByText("Activo", { exact: true })).toBeVisible();
    };
    const agenda = async () => {
      await openCalendar();
      await page.getByRole("button", { name: "Agenda", exact: true }).click();
    };
    const visible = (text: string | RegExp) => page.getByText(text).filter({ visible: true }).first();
    const checkWithout = async () => {
      await open("Vista General");
      await expect(page.getByTestId("toggle-agenda")).toBeVisible();
      await expect(section).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Hábitos", exact: true })).toHaveCount(0);
      await expectPaletteGoTo(page, "Hábitos", false);
      await expect(call("habits_list")).rejects.toThrow(/método/i);
      await expect(page.getByText(/método/i)).toHaveCount(0);
    };

    await install("Ejercicio", "exercise");
    await install("Metas", "goals");
    await checkWithout();
    // Nothing writes the default habits behind the user's back.
    expect(existsSync(join(data, "habits"))).toBe(false);

    // An exercise gets its hour from its own row, without Habits.
    await call("ex_save", "", { name: "Remo QA", day: WEEKDAY_KEYS[weekday(new Date())] });
    await open("Ejercicio");
    await page.getByRole("button", { name: /^Hoy/ }).first().click();
    const row = page.getByText("Remo QA", { exact: true }).filter({ visible: true }).first();
    await row.hover();
    await page.getByRole("button", { name: "Horario", exact: true }).first().click();
    await page.locator('input[type="time"]').filter({ visible: true }).first().fill("18:15");
    await page.getByRole("button", { name: "Guardar horario", exact: true }).click();
    await expect(page.getByRole("button", { name: "18:15", exact: true }).first()).toBeVisible();
    await agenda();
    await expect(visible(/Remo QA/)).toBeVisible();

    await install("Hábitos", "habits");
    const habit = await call("habits_add", { name: "Meditar QA", time: "07:30", in_calendar: true }) as { id: string };
    await call("habits_set_done", day, habit.id, true);
    const goal = await call("goals_create", { name: "Meta QA" }) as { id: string };
    const item = await call("goals_item_create", goal.id, "Submeta QA", "", { habit_links: [habit.id] }) as { id: string };
    const files = [join(data, "habits", "habits_config.json"), join(data, "habits", day.slice(0, 4), day.slice(5, 7), `${day}.md`)];
    const original = files.map((file) => readFileSync(file));
    const checkWith = async () => {
      await expectPaletteGoTo(page, "Hábitos", true);
      await open("Vista General");
      await expect(section.getByText("Meditar QA", { exact: true })).toBeVisible();
      await open("Hábitos");
      await expect(visible("Meditar QA")).toBeVisible();
      await agenda();
      await expect(visible(/Meditar QA/)).toBeVisible();
      await expect(visible(/Remo QA/)).toBeVisible();
    };
    await checkWith();

    await open("Tienda");
    await uninstallKeepingData(card("Hábitos"));
    await expect(card("Hábitos").getByText("No instalado", { exact: true })).toBeVisible();
    expect(existsSync(join(env.NV_E2E_HOME, ".notevault", "module-packages", "habits.pkg"))).toBe(false);
    await checkWithout();
    await agenda();
    await expect(visible(/Remo QA/)).toBeVisible();
    await expect(page.getByText(/Meditar QA/).filter({ visible: true })).toHaveCount(0);
    // A sub-goal saved meanwhile keeps its habit.
    await call("goals_item_update", goal.id, item.id, { name: "Submeta QA 2", habit_links: [habit.id] });
    expect(files.map((file) => readFileSync(file))).toEqual(original);

    await install("Hábitos", "habits");
    await checkWith();
    expect(files.map((file) => readFileSync(file))).toEqual(original);
    await expect(call("goals_get", goal.id)).resolves.toMatchObject({ items: [expect.objectContaining({ name: "Submeta QA 2", habit_links: [habit.id] })] });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
