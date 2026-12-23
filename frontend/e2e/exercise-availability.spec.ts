import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { todayIso } from "../src/core/dates";
import { ExerciseManager } from "../src/core/exerciseManager";
import { TaskManager } from "../src/core/taskManager";
import { WEEKDAY_KEYS } from "../src/core/vaultFormat";
import { sandboxEnv } from "./helpers";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");

test("Vista General y ambas barras funcionan sin Ejercicio y el entrenamiento reaparece al reconectarlo", async () => {
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  const today = new Date();
  const exercise = new ExerciseManager(vault);
  const press = exercise.add_exercise("Press de prueba", WEEKDAY_KEYS[(today.getDay() + 6) % 7]!, "", "4x5", "", "");
  exercise.set_entry(today, press.id, { done: true, reps: 5 });
  const history = exercise.day_path(today);
  const original = readFileSync(history);
  new TaskManager(vault).create("Tarea de prueba sin Ejercicio", { due: today });

  const launch = (withoutExercise: boolean) => electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    cwd: frontend,
    env: { ...env, NV_E2E_WITHOUT_EXERCISE: withoutExercise ? "1" : "0" },
  });

  let app: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    app = await launch(true);
    let page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
    await expect(page.getByText("Tarea de prueba sin Ejercicio", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("EJERCICIO", { exact: true })).toHaveCount(0);
    await expect(page.locator("#ejercicio-section")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ejercicio", exact: true })).toHaveCount(0);
    await expect(page.locator("#sidebarLinks")).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true })).toBeVisible();

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1000, 800));
    await expect(page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true })).toHaveAttribute("title", "Calendario");
    await expect(rail.getByRole("button", { name: "Ejercicio", exact: true })).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+Shift+P");
    const commands = page.getByPlaceholder("Escribe un comando…");
    await commands.fill("Ejercicio");
    await expect(page.getByText("Ejercicio", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");

    const call = (method: string, args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    await expect(call("ex_mark", [todayIso(today), press.id, false])).rejects.toThrow(/método/i);
    await expect(call("nutri_suggest_targets", [])).resolves.toHaveProperty("suggested");
    await expect(call("nutri_coach_context", [])).resolves.toHaveProperty("targetCalories");
    expect(readFileSync(history)).toEqual(original);

    await app.close();
    app = undefined;
    app = await launch(false);
    page = await app.firstWindow();
    await page.getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.locator("#ejercicio-section").getByText("Press de prueba", { exact: true }).first()).toBeVisible();
    await expect(call("home_overview", [])).resolves.toMatchObject({
      exercise: { rows: [expect.objectContaining({ id: press.id, entry: expect.objectContaining({ done: true, reps: 5 }) })] },
    });
    expect(readFileSync(history)).toEqual(original);
  } finally {
    await app?.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
