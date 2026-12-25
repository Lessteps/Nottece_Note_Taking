import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { todayIso } from "../src/core/dates";
import { expectPaletteGoTo, installIncluded, sandboxEnv, storeButton, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Tareas viene instalado, se desinstala sin perder nada, sigue fuera al reabrir y vuelve sin conexión", async () => {
  const env = sandboxEnv();
  const tasksDir = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "tareas");
  const stored = join(env.NV_E2E_HOME, ".notevault", "module-packages", "tareas.pkg");
  const day = todayIso();
  const errors: string[] = [];
  const launch = async () => {
    const app = await electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
    const page = await app.firstWindow();
    page.on("pageerror", (error) => errors.push(error.message));
    // The main process is the one that downloads: any attempt fails, as without connection.
    await app.evaluate(() => { globalThis.fetch = () => Promise.reject(new Error("offline")); });
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await rail.getByRole("button", { name: "Vista General", exact: true }).waitFor();
    const open = (name: string) => rail.getByRole("button", { name, exact: true }).click();
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    const visible = (text: string | RegExp) => page.getByText(text).filter({ visible: true }).first();
    const agenda = async () => {
      await page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
      await page.getByRole("button", { name: "Agenda", exact: true }).click();
    };
    const kinds = async () => {
      await page.getByRole("button", { name: "Crear", exact: true }).click();
      const items = await page.getByRole("menuitem").allInnerTexts();
      await page.keyboard.press("Escape");
      return items.map((text) => text.trim());
    };
    const checkWith = async () => {
      await expectPaletteGoTo(page, "Tareas", true);
      await open("Tareas");
      await expect(visible("Pagar la luz QA")).toBeVisible();
      await open("Vista General");
      await expect(page.locator("#tareas-section").getByText("Pagar la luz QA", { exact: true })).toBeVisible();
      await agenda();
      await expect(visible(/Pagar la luz QA/)).toBeVisible();
      await expect(visible(/Dentista QA/)).toBeVisible();
      expect(await kinds()).toEqual(["Evento", "Tarea"]);
    };
    const checkWithout = async () => {
      await open("Vista General");
      await expect(page.getByTestId("toggle-agenda")).toBeVisible();
      await expect(page.locator("#tareas-section")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Tareas", exact: true })).toHaveCount(0);
      await expectPaletteGoTo(page, "Tareas", false);
      await agenda();
      await expect(visible(/Dentista QA/)).toBeVisible();
      await expect(page.getByText(/Pagar la luz QA/).filter({ visible: true })).toHaveCount(0);
      expect(await kinds()).toEqual(["Evento"]);
      await expect(call("tasks_list")).rejects.toThrow(/método/i);
      await expect(page.getByText(/método/i)).toHaveCount(0);
    };
    return { app, page, call, checkWith, checkWithout, card: page.getByRole("article", { name: "Tareas", exact: true }) };
  };

  let session = await launch();
  try {
    // A new vault has it from the start, and the first-time question does not offer it.
    await expect(session.page.getByTestId("modules-welcome")).toBeVisible();
    await expect(session.page.getByTestId("modules-welcome").getByRole("checkbox", { name: "Tareas" })).toHaveCount(0);
    expect(existsSync(stored)).toBe(true);
    await session.call("tasks_create", { name: "Pagar la luz QA", due: day, due_time: "18:00" });
    await session.call("cal_save", { mode: "create", kind: "event", title: "Dentista QA", date: day, start: "10:00", duration: 30 });
    const files = () => readdirSync(tasksDir).sort().map((file) => `${file}\n${readFileSync(join(tasksDir, file), "utf8")}`);
    const original = files();
    await session.checkWith();

    await storeButton(session.page).click();
    await uninstallKeepingData(session.card);
    await expect(session.card.getByText("No instalado", { exact: true })).toBeVisible();
    expect(existsSync(stored)).toBe(false);
    await session.checkWithout();
    expect(files()).toEqual(original);

    // Removing it is remembered.
    await session.app.close();
    session = await launch();
    await session.checkWithout();
    await expect(session.page.getByTestId("modules-suggested")).toHaveCount(0);

    await installIncluded(session.page, "Tareas");
    await session.checkWith();
    expect(files()).toEqual(original);

    // The package another version of the app left there is replaced when it opens, without connection.
    const good = readFileSync(stored);
    await session.app.close();
    writeFileSync(stored, "the package of another version");
    session = await launch();
    await session.checkWith();
    expect(readFileSync(stored).equals(good)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await session.app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
