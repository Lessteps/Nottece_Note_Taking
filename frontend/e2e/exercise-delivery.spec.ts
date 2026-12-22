import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { todayIso } from "../src/core/dates";
import { WEEKDAY_KEYS } from "../src/core/vaultFormat";
import { sandboxEnv } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("el instalador base usa el paquete oficial de Ejercicio, sin perder la bóveda al quitarlo", async () => {
  test.setTimeout(90_000);
  const env = sandboxEnv();
  const local = join(env.NV_E2E_HOME, ".notevault", "module-packages", "ejercicio.pkg");
  const damaged = join(env.NV_E2E_HOME, "damaged.nvmodule");
  const note = join(env.NV_E2E_HOME, "NoteVault", "Nota sin módulos.md");
  const launch = () => electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
    const workout = page.locator("#ejercicio-section");
    await expect(workout).toHaveCount(0);
    await expect(rail.getByRole("button", { name: "Ejercicio", exact: true })).toHaveCount(0);
    const manifest = JSON.parse(readFileSync(join(delivery!, "dist-electron", "exercise-catalog.json"), "utf8"));
    const official = join(delivery!, "modules", manifest.assetName);
    const corrupted = readFileSync(official);
    corrupted[0] = (corrupted[0] ?? 0) ^ 1;
    writeFileSync(damaged, corrupted);
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<any> } };
      return nv.invoke(method, args);
    }, { method, args });
    await expect(call("ex_list")).rejects.toThrow(/método/i);
    await page.getByRole("button", { name: "Nueva Nota", exact: true }).click();
    const prompt = page.getByRole("dialog");
    await prompt.getByRole("textbox").fill("Nota sin módulos");
    await prompt.getByRole("button", { name: "Crear" }).click();
    await expect.poll(() => existsSync(note)).toBe(true);
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    const module = page.getByRole("article", { name: "Ejercicio", exact: true });
    const closeManager = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(module.getByText("No instalado", { exact: true })).toBeVisible();
    const useFile = async (file: string) => {
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog;
      }, file);
      await module.getByRole("button", { name: "Importar archivo oficial" }).click();
    };
    await useFile(damaged);
    await expect(module.getByRole("alert")).toContainText("integridad");
    expect(existsSync(local)).toBe(false);
    await useFile(official);
    await expect(module.getByText("Activo", { exact: true })).toBeVisible();
    expect(readFileSync(local).equals(readFileSync(official))).toBe(true);
    await closeManager();
    await rail.getByRole("button", { name: "Ejercicio", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Vista general", exact: true })).toBeVisible();
    await expect(call("ex_list")).resolves.toEqual([]);
    const image = () => page.evaluate(() => new Promise<number>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth);
      img.onerror = () => resolve(0);
      img.src = "workout-guide-assets/bench-press/frame-1.png";
    }));
    expect(await image()).toBeGreaterThan(0);

    const now = new Date();
    const day = todayIso(now);
    const { id } = await call("ex_save", "", { name: "Press de prueba", day: WEEKDAY_KEYS[(now.getDay() + 6) % 7] });
    await call("ex_mark", day, id, true, 55, 5);
    const log = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "ejercicio", day.slice(0, 4), day.slice(5, 7), `${day}.json`);
    const history = readFileSync(log);
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    const mark = workout.getByRole("button", { name: "Press de prueba" });
    await expect(mark).toBeVisible();
    await expect(workout.getByText("1/1 completados", { exact: false })).toBeVisible();
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    await module.getByRole("button", { name: "Desinstalar", exact: true }).click();
    await expect(module.getByText("No instalado", { exact: true })).toBeVisible();
    expect(existsSync(local)).toBe(false);
    await expect(call("ex_mark", day, id, false)).rejects.toThrow(/método/i);
    expect(readFileSync(log)).toEqual(history);
    expect(existsSync(note)).toBe(true);
    await closeManager();
    await expect(workout).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Hábitos de hoy" })).toBeVisible();
    await expect(rail.getByRole("button", { name: "Ejercicio", exact: true })).toHaveCount(0);
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();

    const url = `https://github.com/Lessteps/Nottece_Note_Taking/releases/download/${manifest.releaseTag}/${manifest.assetName}`;
    await app.evaluate((_, { url, file }) => {
      const fs = process.getBuiltinModule("node:fs")!;
      let requests = 0;
      globalThis.fetch = async (input) => {
        if (String(input) !== url) throw new Error("Destino de catálogo inesperado");
        if (++requests === 1) return new Response(null, { status: 404 });
        return new Response(new Uint8Array(fs.readFileSync(file)));
      };
    }, { url, file: official });
    const download = module.getByRole("button", { name: "Instalar", exact: true });
    await download.click();
    await expect(module.getByRole("alert")).toContainText("aún no está disponible");
    expect(existsSync(local)).toBe(false);
    await download.click();
    await expect(module.getByText("Activo", { exact: true })).toBeVisible();
    await closeManager();
    // Vista General stays open across both operations: no tab switch or restart to refresh it.
    await expect(mark).toBeVisible();
    await expect(workout.getByText("1/1 completados", { exact: false })).toBeVisible();
    expect(readFileSync(log)).toEqual(history);
    await mark.click();
    await expect.poll(async () => (await call("ex_days", day, day))[0]?.log[id]?.done).toBe(false);
    await mark.click();
    await expect.poll(async () => (await call("ex_days", day, day))[0]?.log[id]?.done).toBe(true);
    const updatedHistory = readFileSync(log);
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await expect(call("ex_days", day, day)).resolves.toMatchObject([{ log: { [id]: { done: true, reps: 5 } } }]);
    await page.getByRole("navigation", { name: "Módulos", exact: true })
      .getByRole("button", { name: "Vista General", exact: true }).click();
    await expect(page.locator("#ejercicio-section").getByText("1/1 completados", { exact: false })).toBeVisible();
    expect(await image()).toBeGreaterThan(0);
    expect(readFileSync(log)).toEqual(updatedHistory);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
