// Software projects in the real app: epics, stories, points, criteria and complete bugs.
import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let win: Page;

const tab = (name: string) => win.getByRole("tab", { name, exact: true });
const cardOf = (title: string) => win.locator("[data-card]", { hasText: title });
const task = () => win.getByRole("dialog", { name: "Detalle de la tarea" });
const creating = () => win.getByRole("dialog", { name: /^Crear tarea en/ });

test.beforeAll(async () => {
  app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env: sandboxEnv() });
  win = await app.firstWindow();
  await win.setViewportSize({ width: 1600, height: 900 });
  await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
  await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Proyectos" }).click();
  await win.locator("main").getByRole("button", { name: "Nuevo proyecto" }).click();
  await win.getByRole("dialog", { name: "Nuevo proyecto" }).getByRole("button", { name: /Software/ }).click();
  await expect(win.getByLabel(/^Proyecto de software/)).toBeChecked();
  await win.getByLabel(/^Empezar con/).uncheck();
  await win.getByLabel("Nombre", { exact: true }).fill("Tienda");
  await win.getByRole("button", { name: "Crear proyecto" }).click();
});
test.afterAll(async () => { await app?.close(); });

test("NV-PS-001 an epic holds stories, with their form, points and criteria", async () => {
  await tab("Épicas").click();
  await win.getByRole("button", { name: "Nueva épica" }).click();
  await creating().getByLabel("Título").fill("Pagos");
  await creating().getByRole("button", { name: "Crear", exact: true }).click();
  await expect(task().getByLabel("Añadir historia")).toBeVisible();
  await win.keyboard.press("Escape");

  await win.getByRole("button", { name: "Ver estadísticas" }).or(win.getByTitle(/estadísticas/i)).first().click();
  await win.getByRole("button", { name: "Historia", exact: true }).first().click();
  await expect(creating().getByLabel("Tipo")).toHaveValue("Historia");
  await creating().getByLabel("Título").fill("Pagar con tarjeta");
  await creating().getByLabel("Como", { exact: true }).fill("clienta");
  await creating().getByLabel("Quiero").fill("pagar con tarjeta");
  await creating().getByLabel("Puntos").selectOption("5");
  await creating().getByLabel(/^Criterios/).fill("Acepta Visa\nAvisa si falla");
  await creating().getByRole("button", { name: "Crear", exact: true }).click();
  await win.keyboard.press("Escape");
  await expect(win.getByText("0 de 5 puntos hechos")).toBeVisible();
});

test("NV-PS-002 the board shows what each task has, and not the epic", async () => {
  await tab("Tablero").click();
  await win.getByLabel("Ciclo", { exact: true }).selectOption({ label: "Todas las tareas" });
  await expect(win.locator("[data-card]")).toHaveCount(1);
  await expect(cardOf("Pagar con tarjeta")).toContainText("Pagos");
  await expect(cardOf("Pagar con tarjeta")).toContainText("☑ 0/2");
  await expect(win.locator("[data-column='Por hacer'] header")).toContainText("5 puntos");
  await win.screenshot({ path: test.info().outputPath("board.png") });
});

test("NV-PS-003 finishing with criteria left is allowed and says so; what is checked stays", async () => {
  await cardOf("Pagar con tarjeta").click();
  await expect(task().getByLabel("Descripción")).toHaveValue("**Como** clienta\n**quiero** pagar con tarjeta");
  await task().getByLabel("Se cumple: Acepta Visa").check();
  await task().getByLabel("Añadir criterio").fill("Guarda el recibo");
  await win.keyboard.press("Enter");
  await win.screenshot({ path: test.info().outputPath("story.png") });
  await task().getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(cardOf("Pagar con tarjeta")).toContainText("☑ 1/3");
  await cardOf("Pagar con tarjeta").dragTo(win.locator("[data-column='Hecho']"));
  await expect(win.getByText("TIE-2 se terminó con 2 criterios sin marcar.")).toBeVisible();
  await expect(win.locator("[data-column='Hecho'] [data-card]")).toHaveCount(1);
});

test("NV-PS-004 a bug has its severity and how to repeat it", async () => {
  await win.getByRole("button", { name: "Crear tarea" }).click();
  await creating().getByLabel("Tipo").selectOption("Error");
  await creating().getByLabel("Título").fill("El botón no responde");
  await creating().getByLabel("Gravedad").selectOption("Crítica");
  await creating().getByLabel(/^Pasos/).fill("Abrir la tienda\nPulsar Pagar");
  await win.screenshot({ path: test.info().outputPath("bug.png") });
  await creating().getByRole("button", { name: "Crear", exact: true }).click();
  await expect(task().getByLabel("Descripción")).toHaveValue("### Pasos para repetirlo\n1. Abrir la tienda\n2. Pulsar Pagar");
  await win.keyboard.press("Escape");
  await expect(cardOf("El botón no responde")).toContainText("Crítica");
});

test("NV-PS-005 any other project keeps its submetas and nothing of this", async () => {
  await win.locator("aside[class*='w-[240px]']").getByRole("button", { name: "Tablero" }).click();
  await win.locator("main").getByRole("button", { name: "Nuevo proyecto" }).click();
  await win.getByRole("dialog", { name: "Nuevo proyecto" }).getByRole("button", { name: /En blanco/ }).click();
  await win.getByLabel("Nombre", { exact: true }).fill("Casa");
  await win.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(tab("Submetas")).toBeVisible();
  await win.getByRole("button", { name: "Crear tarea" }).click();
  await expect(creating().getByLabel("Tipo").getByRole("option")).toHaveCount(5);
  await expect(creating().getByLabel("Puntos")).toHaveCount(0);
});
