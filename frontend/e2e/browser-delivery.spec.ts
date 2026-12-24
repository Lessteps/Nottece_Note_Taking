import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { createServer } from "node:http";
import { existsSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { installOfficial, sandboxEnv, storeButton, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("el Navegador Web se instala, abre páginas y se va sin dejar ninguna abierta", async () => {
  const env = sandboxEnv();
  const site = createServer((_req, res) => res.setHeader("Content-Type", "text/html").end("<title>Sitio de prueba</title><h1>Hola</h1>"));
  await new Promise<void>((ok) => { site.listen(0, "127.0.0.1", ok); });
  const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  try {
    const page = await app.firstWindow();
    const strip = page.getByRole("complementary", { name: "Acceso panel lateral" });
    const globe = strip.getByRole("button", { name: "Navegador Web", exact: true });
    const skills = () => page.evaluate(async () => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<{ skills: { id: string }[] }> } };
      return (await nv.invoke("chat_skills", [])).skills.map((s) => s.id);
    });
    const guests = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => w.getType() === "webview").length);
    await expect(storeButton(page)).toBeVisible();
    await expect(globe).toHaveCount(0);
    const inPalette = async () => {
      const palette = page.getByRole("dialog", { name: "Paleta de comandos" });
      await page.keyboard.press("ControlOrMeta+Shift+P");
      await expect(palette.getByRole("button", { name: /Vista General/ }).first()).toBeVisible();
      await palette.getByRole("textbox").fill("navegador con");
      const found = await palette.getByRole("button", { name: /navegador con restricciones/i }).count();
      await page.keyboard.press("Escape");
      return found;
    };
    expect(await inPalette()).toBe(0);
    expect(await skills()).not.toContain("web");

    await installOfficial(app, page, "Navegador Web", "web");
    await expect(page.getByRole("region", { name: "Complementos" }).getByRole("article", { name: "Navegador Web", exact: true })).toBeVisible();
    expect(await skills()).toContain("web");
    expect(await inPalette()).toBe(1);
    await globe.click();
    await page.getByRole("button", { name: "Abrir la primera página" }).click();
    const address = page.getByPlaceholder(/ingresar URL/);
    await address.fill(url);
    await address.press("Enter");
    const history = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "web", "historial");
    await expect.poll(() => existsSync(history)).toBe(true);
    await expect.poll(guests).toBe(1);

    await storeButton(page).click();
    const card = page.getByRole("article", { name: "Navegador Web", exact: true });
    await uninstallKeepingData(card);
    await expect(card.getByText("No instalado", { exact: true })).toBeVisible();
    await expect(globe).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Navegador Web" })).toHaveCount(0);
    await expect.poll(guests).toBe(0);
    expect(await skills()).not.toContain("web");
    expect(existsSync(history)).toBe(true);
    expect(JSON.parse(readFileSync(join(delivery!, "dist-electron", "web-catalog.json"), "utf8")).id).toBe("web");
  } finally {
    await app.close();
    site.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
