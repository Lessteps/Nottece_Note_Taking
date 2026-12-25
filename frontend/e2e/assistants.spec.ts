import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installOfficial, sandboxEnv, storeButton } from "./helpers";

const modular = Boolean(process.env.NV_EXERCISE_DELIVERY_DIR);

/** The app at 1280 px with a copy-and-paste provider, so nothing leaves the machine. */
async function launch(modules = [["Alimentación", "nutrition"], ["Finanzas", "finance"]], env = sandboxEnv()): Promise<{ app: ElectronApplication; page: Page }> {
  mkdirSync(join(env.NV_E2E_HOME, ".notevault"), { recursive: true });
  writeFileSync(join(env.NV_E2E_HOME, ".notevault", "settings.json"), JSON.stringify({ ai: { provider: "bridge_claude" } }));
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_DELIVERY_DIR ?? ".", "--no-sandbox", "--disable-gpu"], env });
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => void ((globalThis as { opened?: string }).opened = url);
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 860 });
  if (modular) {
    for (const [name, id] of modules) await installOfficial(app, page, name!, id!);
  }
  return { app, page };
}

/** The same home opened again. */
async function relaunch(env: ReturnType<typeof sandboxEnv>): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_DELIVERY_DIR ?? ".", "--no-sandbox", "--disable-gpu"], env });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 860 });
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
    await expect(page.getByText("Te propongo cada cambio y tú lo confirmas.")).toBeVisible();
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
    // The module, wherever it was installed from, says what is wrong with a proposal.
    const ref = { key: "x", fence: "nutrition-action", body: '{"action":"add_meal_item","item":{"name":"Pan"}}' };
    const [wrong, general] = (await invoke(page, "chat_actions_preview", [{ ...ref, own: "alimentacion" }, ref])) as { error: string }[];
    expect(wrong!.error).toBe("Falta decir en qué comida.");
    // Its own assistant needs no permission; the general chat does.
    expect(general!.error).toContain("no tiene permiso para proponer cambios en Alimentación");
    const water = () => page.evaluate(() =>
      (window as unknown as { nv: { invoke(m: string, a: unknown[]): Promise<{ consumedWater: number }> } }).nv.invoke("nutri_coach_context", []).then((c) => c.consumedWater));
    expect(await water()).toBe(0); // nothing is saved until the person accepts it
    await chat.getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect.poll(water).toBe(2000);

    // The conversation is in its history, and only there.
    await chat.getByRole("button", { name: "Nueva conversación" }).click();
    await chat.getByRole("button", { name: "Historial" }).click();
    await chat.getByText("Tomé dos litros de agua").first().click();
    await expect(chat.getByText("Muy bien.")).toBeVisible();
    // What was applied stays applied, and can still be undone.
    await expect(chat.getByRole("button", { name: "Aplicar", exact: true })).toHaveCount(0);
    await chat.getByRole("button", { name: "Deshacer" }).click();
    await expect.poll(water).toBe(0);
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
    await storeButton(page).click();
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

const iso = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const THREE = [
  "Te propongo esto:",
  ["finance-action", { action: "add_movement", movement: { type: "gasto", amount: 15000, what: "Súper", date: iso(0) } }],
  ["calendario-action", { action: "create_event", title: "Entreno", date: iso(1), start: "07:00", duration_min: 60 }],
  ["tareas-action", { action: "create_task", name: "Pagar la luz", due: iso(2) }],
].map((x) => (typeof x === "string" ? x : `\`\`\`${x[0]}\n${JSON.stringify(x[1])}\n\`\`\``)).join("\n\n");
const invoke = (page: Page, method: string, ...args: unknown[]) =>
  page.evaluate(([m, a]) => (window as unknown as { nv: { invoke(m: string, a: unknown[]): Promise<unknown> } }).nv.invoke(m as string, a as unknown[]), [method, args] as const);
const clip = (app: ElectronApplication) => app.evaluate(({ clipboard }) => clipboard.readText());

test("un mensaje con varios cambios: permiso, aplicar todo, deshacer y seguir así al reabrir, tenga los módulos que tenga", async () => {
  test.setTimeout(100_000);
  const env = sandboxEnv();
  let { app, page } = await launch([], env); // the modular build starts with no module at all
  try {
    await goTo(page, "Tareas");
    await invoke(page, "tasks_create", { name: "Tarea secreta" });
    await page.getByRole("button", { name: "Asistente IA", exact: true }).click();
    const chat = page.getByRole("complementary", { name: "Asistente", exact: true });
    const say = async (text: string) => {
      await chat.getByRole("textbox").fill(text);
      await chat.getByRole("textbox").press("Enter");
      await expect.poll(() => clip(app)).toContain(text);
      return clip(app);
    };
    expect(await say("¿Qué tengo pendiente?")).not.toContain("Tarea secreta");
    await chat.getByTestId("chat-access").getByRole("button", { name: "Permitir todo" }).click();
    await expect(chat.getByTestId("chat-access")).toHaveCount(0);
    const asked = await say("Gasté 15.000 en el súper, mañana entreno a las 7 y pasado pago la luz");
    expect(asked).toContain("Tarea secreta");
    expect(asked.includes("finance-action")).toBe(!modular);

    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), THREE);
    await chat.getByRole("button", { name: "Pegar respuesta" }).click();
    const cards = chat.getByTestId("action-card");
    await expect(cards).toHaveCount(3);
    await expect(chat).not.toContainText("create_task");
    if (modular) {
      await expect(cards.nth(0)).toContainText("El módulo de esta propuesta no está instalado.");
      await cards.nth(1).getByRole("button", { name: "Aplicar" }).click();
      await cards.nth(2).getByRole("button", { name: "Aplicar" }).click();
      await installOfficial(app, page, "Finanzas", "finance");
      // The chat asks about the new module only, and its card waits for the answer.
      await expect(chat.getByTestId("chat-access")).toContainText("cambios en Finanzas?");
      await expect(cards.nth(0)).toContainText("no tiene permiso para proponer cambios en Finanzas");
      await chat.getByTestId("chat-access").getByRole("button", { name: "Permitir", exact: true }).click();
      await expect(cards.nth(0)).toHaveAttribute("data-state", "ready");
      await cards.nth(0).getByRole("button", { name: "Aplicar" }).click();
      await goTo(page, "Tareas");
    } else await chat.getByRole("button", { name: "Aplicar todo (3)" }).click();
    for (const i of [0, 1, 2]) await expect(cards.nth(i)).toHaveAttribute("data-state", "applied");
    // The open screen shows it without being asked to.
    await expect(page.getByText("Pagar la luz").first()).toBeVisible();
    expect(JSON.stringify(await invoke(page, "cal_range", iso(1), iso(1)))).toContain("Entreno");
    expect(JSON.stringify(await invoke(page, "fin_range", iso(0), iso(0)))).toContain("Súper");

    await cards.nth(2).getByRole("button", { name: "Deshacer" }).click();
    await expect(cards.nth(2)).toHaveAttribute("data-state", "undone");
    expect(JSON.stringify(await invoke(page, "tasks_list"))).not.toContain("Pagar la luz");
    expect(JSON.stringify(await invoke(page, "tasks_list"))).toContain("Tarea secreta");
    await page.screenshot({ path: test.info().outputPath("cards.png") });

    await app.close();
    ({ app, page } = await relaunch(env));
    await goTo(page, "Tareas");
    const again = page.getByRole("complementary", { name: "Asistente", exact: true });
    await expect(again).toBeVisible(); // the chat was open
    await again.getByRole("button", { name: "Historial" }).click();
    await again.getByText(/Gasté 15.000|Qué tengo pendiente/).first().click();
    const kept = again.getByTestId("action-card");
    await expect(kept.nth(0)).toHaveAttribute("data-state", "applied");
    await expect(kept.nth(2)).toHaveAttribute("data-state", "undone");
    await kept.nth(0).getByRole("button", { name: "Deshacer" }).click();
    await expect(kept.nth(0)).toHaveAttribute("data-state", "undone");
    expect(JSON.stringify(await invoke(page, "fin_range", iso(0), iso(0)))).not.toContain("Súper");
  } finally {
    await app.close();
  }
});
