import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { todayIso } from "../src/core/dates";
import { NutritionManager } from "../src/core/nutritionManager";
import { expectPaletteGoTo, sandboxEnv } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Alimentación vuelve a Vista General con los mismos registros, sin necesitar Ejercicio", async () => {
  const env = sandboxEnv();
  const manager = new NutritionManager(join(env.NV_E2E_HOME, "NoteVault"));
  const day = todayIso();
  const launch = () => electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    const section = page.locator("#alimentacion-section");
    const nutrition = rail.getByRole("button", { name: "Alimentación", exact: true });
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
    await expect(nutrition).toHaveCount(0);
    await expect(section).toHaveCount(0);
    await expect(call("nutri_water_set", day, 500)).rejects.toThrow(/método/i);
    expect(existsSync(manager.dayPath(day))).toBe(false);
    await expectPaletteGoTo(page, "Alimentación", false);

    const manifest = JSON.parse(readFileSync(join(delivery!, "dist-electron", "nutrition-catalog.json"), "utf8"));
    const official = join(delivery!, "modules", manifest.assetName);
    const local = join(env.NV_E2E_HOME, ".notevault", "module-packages", "alimentacion.pkg");
    const damaged = join(env.NV_E2E_HOME, "damaged.nvmodule");
    const bytes = readFileSync(official);
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    writeFileSync(damaged, bytes);
    const card = page.getByRole("article", { name: "Alimentación", exact: true });
    const manage = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    const close = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Vista General", exact: true }).click();
    const importPackage = async (file: string) => {
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog;
      }, file);
      await card.getByRole("button", { name: "Importar archivo oficial" }).click();
    };
    const install = async () => {
      await importPackage(official);
      await expect(card.getByText("Activo", { exact: true })).toBeVisible();
      expect(readFileSync(local).equals(readFileSync(official))).toBe(true);
      await close();
      await expect(section).toBeVisible();
    };
    await manage();
    await expect(card.getByText("No instalado", { exact: true })).toBeVisible();
    await importPackage(damaged);
    await expect(card.getByRole("alert")).toContainText("integridad");
    expect(existsSync(local)).toBe(false);
    await install();
    await expectPaletteGoTo(page, "Alimentación", true);
    await expect(rail.getByRole("button", { name: "Ejercicio", exact: true })).toHaveCount(0);
    await nutrition.click();
    await expect(page.getByTestId("nutrition-module")).toBeVisible();
    const meal = { name: "Avena QA", calories: 275, amount: 1, unit: "porción" };
    await call("nutri_item_add", day, "desayuno", meal);
    await call("nutri_water_set", day, 825);
    const diary = readFileSync(manager.dayPath(day));
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(section.getByText(meal.name, { exact: true })).toBeVisible();
    await expect(section).toContainText("0.8 L");

    await manage();
    await card.getByRole("button", { name: "Desinstalar", exact: true }).click();
    await expect(card.getByText("No instalado", { exact: true })).toBeVisible();
    await close();
    await expect(section).toHaveCount(0);
    await expect(nutrition).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
    expect(existsSync(local)).toBe(false);
    await expect(call("nutri_item_add", day, "desayuno", meal)).rejects.toThrow(/método/i);
    await expectPaletteGoTo(page, "Alimentación", false);
    expect(readFileSync(manager.dayPath(day))).toEqual(diary);
    await manage();
    await install();
    await expect(section.getByText(meal.name, { exact: true })).toBeVisible();
    await expect(section).toContainText("0.8 L");
    expect(readFileSync(manager.dayPath(day))).toEqual(diary);
    await section.getByRole("button", { name: "Añadir Alimento", exact: true }).click();
    await page.getByPlaceholder(/Buscar alimento/).fill("Fruta QA");
    await page.getByRole("button", { name: /Añadir «Fruta QA»/ }).click();
    await expect(section.getByText("Fruta QA", { exact: true })).toBeVisible();
    const updatedDiary = readFileSync(manager.dayPath(day));
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.locator("#alimentacion-section").getByText(meal.name, { exact: true })).toBeVisible();
    expect(readFileSync(manager.dayPath(day))).toEqual(updatedDiary);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
