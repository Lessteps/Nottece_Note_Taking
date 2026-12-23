import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installOfficial, sandboxEnv } from "./helpers";

const modular = Boolean(process.env.NV_EXERCISE_DELIVERY_DIR);

/** The app at 1280 px with a copy-and-paste provider, so nothing leaves the machine. */
async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const env = sandboxEnv();
  mkdirSync(join(env.NV_E2E_HOME, ".notevault"), { recursive: true });
  writeFileSync(join(env.NV_E2E_HOME, ".notevault", "settings.json"), JSON.stringify({ ai: { provider: "bridge_claude" } }));
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_DELIVERY_DIR ?? ".", "--no-sandbox", "--disable-gpu"], env });
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => void ((globalThis as { opened?: string }).opened = url);
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 860 });
  if (modular) {
    await installOfficial(app, page, "Alimentación", "nutrition");
    await installOfficial(app, page, "Finanzas", "finance");
  }
  return { app, page };
}

const goTo = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name, exact: true }).click();
const who = (page: Page) => page.getByTestId("assistant-name");

test("el asistente cambia con el módulo, se puede elegir otro, y copiar y pegar guarda lo propuesto", async () => {
  test.setTimeout(90_000);
  const { app, page } = await launch();
  try {
    await goTo(page, "Tareas");
    await page.getByRole("button", { name: "Asistente IA", exact: true }).click();
    await expect(who(page)).toHaveText("Asistente general");
    await expect(page.getByText("no los datos de esta sección")).toBeVisible();
    await goTo(page, "Finanzas");
    await expect(who(page)).toHaveText("Asesor Financiero");

    // Another one, without leaving the module.
    await goTo(page, "Tareas");
    await page.getByTestId("assistant-picker").click();
    await page.getByText("Asesor Nutricional", { exact: true }).click();
    await expect(who(page)).toHaveText("Asesor Nutricional");
    const chat = page.getByTestId("module-assistant");
    await chat.getByRole("textbox").fill("Tomé dos litros de agua");
    await chat.getByRole("textbox").press("Enter");
    await expect(chat.getByText(/Consulta copiada/)).toBeVisible();
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain("Tomé dos litros de agua");
    expect(await app.evaluate(() => (globalThis as { opened?: string }).opened)).toMatch(/^https:\/\/claude\.ai/);

    await app.evaluate(({ clipboard }) => clipboard.writeText('Muy bien.\n```nutrition-action\n{"action":"set_water","water_ml":2000}\n```'));
    await chat.getByRole("button", { name: "Pegar respuesta" }).click();
    await expect(chat.getByText("Muy bien.")).toBeVisible();
    const water = () => page.evaluate(() =>
      (window as unknown as { nv: { invoke(m: string, a: unknown[]): Promise<{ consumedWater: number }> } }).nv.invoke("nutri_coach_context", []).then((c) => c.consumedWater));
    expect(await water()).toBe(0); // nothing is saved until the person accepts it
    await chat.getByRole("button", { name: /Fijar/ }).click();
    await expect.poll(water).toBe(2000);

    // The conversation is in its history, and only there.
    await chat.getByRole("button", { name: "Nueva conversación" }).click();
    await chat.getByRole("button", { name: "Historial" }).click();
    await chat.getByText("Tomé dos litros de agua").first().click();
    await expect(chat.getByText("Muy bien.")).toBeVisible();
    await goTo(page, "Finanzas");
    await chat.getByRole("button", { name: "Historial" }).click();
    await expect(chat.getByText("Tomé dos litros de agua")).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("Finanzas cabe junto al chat en una ventana de 1280", async () => {
  test.setTimeout(60_000);
  const { app, page } = await launch();
  try {
    await goTo(page, "Finanzas");
    const quick = page.locator("[data-diario-summary]");
    await expect(quick).toBeVisible();
    await page.getByRole("button", { name: "Asistente IA", exact: true }).click();
    await expect(who(page)).toHaveText("Asesor Financiero");
    // The side column goes below instead of being painted over the summary.
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const summary = await box("[data-diario-summary]");
    const aside = await box("[data-diario-aside]");
    expect(summary.width).toBeGreaterThan(280);
    expect(aside.y).toBeGreaterThanOrEqual(summary.y + summary.height);
  } finally {
    await app.close();
  }
});

test("quitar un módulo se lleva su asistente y el chat sigue", async () => {
  test.skip(!modular, "Requiere el build de distribución modular");
  test.setTimeout(90_000);
  const { app, page } = await launch();
  try {
    await goTo(page, "Tareas");
    await page.getByRole("button", { name: "Asistente IA", exact: true }).click();
    await page.getByTestId("assistant-picker").click();
    await expect(page.getByText("Coach de Entrenamiento", { exact: true })).toHaveCount(0); // never installed
    await page.getByText("Asesor Financiero", { exact: true }).click();
    await expect(who(page)).toHaveText("Asesor Financiero");
    await goTo(page, "Tienda");
    const card = page.getByRole("article", { name: "Finanzas", exact: true });
    await card.getByRole("button", { name: "Desinstalar", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /^Desinstalar / });
    if (await dialog.isVisible().catch(() => false)) await dialog.getByRole("button", { name: "Desinstalar", exact: true }).click();
    await expect(card.getByText("No instalado", { exact: true })).toBeVisible();
    await expect(who(page)).toHaveText("Asistente general");
    await page.getByTestId("assistant-picker").click();
    await expect(page.getByText("Asesor Nutricional", { exact: true })).toBeVisible();
    await expect(page.getByText("Asesor Financiero", { exact: true })).toHaveCount(0);
  } finally {
    await app.close();
  }
});
