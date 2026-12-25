import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { sandboxEnv } from "./helpers";

test("la Configuración reúne los ajustes de la app, y los que se cambian se usan y se conservan", async () => {
  const env = sandboxEnv();
  const launch = () => electron.launch({ args: [".", "--no-sandbox", "--disable-gpu"], env });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const settings = () => page.getByRole("dialog", { name: "Configuración" });
    const section = (name: string) => settings().getByRole("navigation").getByRole("button", { name, exact: true }).click();
    const width = () => page.evaluate(() => window.innerWidth);
    const vault = await page.evaluate(async () => ((await (window as unknown as { nv: { invoke(m: string, a: unknown[]): Promise<{ vault_path: string }> } }).nv.invoke("app_info", [])).vault_path));

    await page.getByRole("button", { name: "Configuración", exact: true }).click();
    await expect(settings().getByRole("heading", { name: "General" })).toBeVisible();
    const folder = settings().getByRole("textbox", { name: "Carpeta de las notas diarias" });
    await folder.fill("Bitácora");
    await folder.press("Enter");

    await section("Apariencia");
    const before = await width();
    await settings().getByRole("button", { name: "Agrandar" }).click();
    await expect(settings().getByLabel("Tamaño actual")).toHaveText("110 %");
    await expect.poll(width).toBeLessThan(before);
    await settings().getByRole("button", { name: "Claro", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await section("Acerca de");
    await expect(settings().getByText(/^Versión \d+\.\d+\.\d+/)).toBeVisible();

    await settings().getByRole("searchbox").fill("angle");
    await settings().getByRole("searchbox").press("Enter");
    await expect(settings().getByRole("heading", { name: "Rendimiento" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(settings()).toHaveCount(0);
    await page.keyboard.press("Control+Shift+D");
    await expect.poll(() => existsSync(join(vault, "Bitácora"))).toBe(true);
    expect(existsSync(join(vault, "Diario"))).toBe(false);

    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.keyboard.press("Control+,");
    await expect(settings().getByRole("textbox", { name: "Carpeta de las notas diarias" })).toHaveValue("Bitácora");
    await section("Apariencia");
    await expect(settings().getByLabel("Tamaño actual")).toHaveText("110 %");
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
