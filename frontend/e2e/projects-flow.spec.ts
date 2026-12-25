// How work comes in and moves, in the real app: the inbox, the lanes of the board and the rules.
import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));
const env = sandboxEnv();
let app: ElectronApplication;
let win: Page;

const tab = (name: string | RegExp) => win.getByRole("tab", { name, exact: true });
const dialog = (name: string | RegExp) => win.getByRole("dialog", { name });
const lane = (name: string) => win.getByRole("region", { name: `Carril ${name}` });
const cell = (name: string, column: string) => win.getByRole("region", { name: `${name}: ${column}` });
const create = async (title: string, type: string) => {
  await win.getByRole("button", { name: "Crear tarea" }).click();
  const form = dialog(/^Crear tarea en/);
  await form.getByLabel(/^Tipo/).selectOption(type);
  await form.getByLabel("Título").fill(title);
  await form.getByRole("button", { name: "Crear", exact: true }).click();
  await dialog("Detalle de la tarea").waitFor();
  await win.keyboard.press("Escape");
  await expect(win.getByRole("dialog")).toHaveCount(0);
};

test.beforeAll(async () => {
  app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env });
  win = await app.firstWindow();
  await win.setViewportSize({ width: 1600, height: 900 });
  await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
  await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Proyectos" }).click();
  await win.locator("main").getByRole("button", { name: "Nuevo proyecto" }).click();
  await win.getByRole("dialog", { name: "Nuevo proyecto" }).getByRole("button", { name: /Software/ }).click();
  await win.getByLabel("Nombre", { exact: true }).fill("Tienda");
  await win.getByLabel(/Empezar con/).uncheck();
  await win.getByLabel("Reglas automáticas").uncheck();
  await win.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(tab("Tablero")).toBeVisible();
});
test.afterAll(async () => { await app?.close(); });

test("NV-PF-001 what is written down waits in the inbox until it is decided", async () => {
  await win.getByRole("button", { name: "Mi trabajo" }).click();
  await win.getByLabel("Anotar algo rápido").fill("Pagar con tarjeta");
  await win.keyboard.press("Enter");
  await win.getByRole("button", { name: "Tienda 1" }).click();
  await expect(tab(/^Bandeja/)).toHaveAttribute("aria-selected", "true");
  await win.getByLabel("Anotar en la bandeja").fill("Cambiar el logo");
  await win.keyboard.press("Enter");
  const items = win.getByRole("list", { name: "Por decidir" }).getByRole("listitem");
  await expect(items).toHaveCount(2);
  await tab("Lista").click();
  await expect(win.locator("main").getByText("Pagar con tarjeta")).toHaveCount(0);

  await tab(/^Bandeja/).click();
  await items.first().getByLabel(/^Tipo de/).selectOption({ label: "Historia" });
  await items.first().getByLabel(/^Prioridad de/).selectOption({ label: "Alta" });
  await win.screenshot({ path: test.info().outputPath("inbox.png") });
  await items.first().getByRole("button", { name: /Al ciclo actual|Aceptar/ }).click();
  await expect(items).toHaveCount(1);
  await items.first().getByRole("button", { name: /^Descartar/ }).click();
  await expect(win.getByText("No hay nada por decidir.")).toBeVisible();
  await tab("Lista").click();
  await expect(win.locator("main").getByText("Pagar con tarjeta")).toBeVisible();
});

test("NV-PF-002 the board is split in lanes, and a card dropped in another one changes with it", async () => {
  await create("Pagos", "Submeta");
  await tab("Tablero").click();
  await win.getByLabel("Carriles").selectOption({ label: "Carriles por épica" });
  await expect(lane("Sin épica").getByText("Pagar con tarjeta")).toBeVisible();
  await win.locator("[data-card]").first().dragTo(cell("Pagos", "En curso"));
  await expect(cell("Pagos", "En curso").getByText("Pagar con tarjeta")).toBeVisible();
  await win.screenshot({ path: test.info().outputPath("lanes.png") });
  await win.getByLabel("Tarjetas", { exact: true }).selectOption({ label: "Tarjetas compactas" });
  await win.getByLabel("Carriles").selectOption({ label: "Carriles por prioridad" });
  await expect(lane("Alta").getByText("Pagar con tarjeta")).toBeVisible();
  await win.screenshot({ path: test.info().outputPath("compact.png") });
  await lane("Alta").getByRole("button", { name: /^Alta/ }).click();
  await expect(win.locator("[data-card]")).toHaveCount(0);
  // Who looks at it keeps it that way in every project and after coming back.
  await tab("Lista").click();
  await tab("Tablero").click();
  await expect(win.getByLabel("Carriles")).toHaveValue("priority");
  await win.getByLabel("Carriles").selectOption("");
});

test("NV-PF-003 a rule closes the epic when its last story is finished, and the history tells it", async () => {
  await win.getByRole("button", { name: "Editar proyecto…" }).click();
  const form = dialog("Editar proyecto");
  await form.getByText("Reglas automáticas").click();
  await form.getByRole("button", { name: /Al terminar todo lo de una épica/ }).click();
  await form.getByRole("button", { name: "Regla", exact: true }).click();
  await form.getByLabel("Motivo de la regla 2").selectOption("overdue");
  await form.getByLabel("Acción de la regla 2").selectOption("priority");
  await win.screenshot({ path: test.info().outputPath("rules.png") });
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);

  await win.locator("[data-card]").first().dragTo(win.locator("[data-column='Hecho']"));
  await tab("Épicas").click();
  await win.locator("main").getByText("Pagos").first().click();
  const peek = dialog("Detalle de la tarea");
  await peek.getByText(/Historial/).first().click();
  await expect(peek.getByText(/→ Hecho \(por una regla\)/)).toBeVisible();
  await win.screenshot({ path: test.info().outputPath("history.png") });
});
