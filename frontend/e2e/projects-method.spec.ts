// The working method of Proyectos in the real app: templates, backlog, cycles and what follows from them.
import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let win: Page;
let root = "";

const iso = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const board = () => win.locator("aside[class*='w-[240px]']").getByRole("button", { name: "Tablero" });
const tab = (name: string) => win.getByRole("tab", { name, exact: true });
const list = (name: string) => win.getByRole("region", { name, exact: true });
/** Rows of a list, by the title of the task. */
const titles = (name: string) => list(name).locator("[data-task] button").allTextContents();

test.beforeAll(async () => {
  const env = sandboxEnv();
  root = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "proyectos");
  app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env });
  win = await app.firstWindow();
  // The five columns at once: a card is not dragged to where nothing is seen.
  await win.setViewportSize({ width: 1900, height: 900 });
  await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
  await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Proyectos" }).click();
});
test.afterAll(async () => { await app?.close(); });

test("NV-PM-001 a project starts from a template, with its columns, tasks and cycles", async () => {
  await win.locator("main").getByRole("button", { name: "Nuevo proyecto" }).click();
  const dialog = win.getByRole("dialog", { name: "Nuevo proyecto" });
  await dialog.getByRole("button", { name: /Marketing/ }).click();
  await expect(dialog.getByLabel("Empezar con 5 tareas de ejemplo")).toBeChecked();
  await dialog.getByLabel("Nombre", { exact: true }).fill("Campaña de verano");
  await dialog.getByRole("button", { name: "Crear proyecto" }).click();
  await tab("Planificar").click();
  await expect(list("Ciclo 1")).toContainText("actual");
  await expect(list("Ciclo 2")).toContainText("próximo");
  await expect.poll(() => titles("Backlog")).toHaveLength(5);
  await tab("Tablero").click();
  await expect(win.locator("[data-column]")).toHaveCount(5);
  await expect(win.locator("[data-column='Publicado']")).toBeVisible();
});

test("NV-PM-002 tasks are planned with the selector, by dragging and by writing them", async () => {
  await tab("Planificar").click();
  await win.getByLabel("Ciclo de CDV-1", { exact: true }).selectOption({ label: "Ciclo 1 · actual" });
  await expect.poll(() => titles("Ciclo 1")).toEqual(["Definir el objetivo y el público"]);
  await list("Backlog").locator("[data-task]", { hasText: "Diseñar las piezas" }).dragTo(list("Ciclo 1").locator("header"));
  await expect.poll(() => titles("Ciclo 1")).toEqual(["Definir el objetivo y el público", "Diseñar las piezas"]);
  await list("Ciclo 2").getByLabel("Añadir tarea a Ciclo 2").fill("Contratar la imprenta");
  await win.keyboard.press("Enter");
  await expect.poll(() => titles("Ciclo 2")).toEqual(["Contratar la imprenta"]);
  await list("Ciclo 1").getByLabel("Objetivo del ciclo 1").fill("Tener el anuncio listo");
  await win.keyboard.press("Enter");

  // The board shows the current cycle, and everything when asked.
  await tab("Tablero").click();
  await expect(win.locator("[data-card]")).toHaveCount(2);
  await win.getByLabel("Ciclo", { exact: true }).selectOption({ label: "Todas las tareas" });
  await expect(win.locator("[data-card]")).toHaveCount(6);
});

test("NV-PM-003 when a cycle ends, what was not finished passes to the next one by itself", async () => {
  await win.getByLabel("Ciclo", { exact: true }).selectOption({ label: "Ciclo actual" });
  await win.locator("[data-card]", { hasText: "Diseñar las piezas" }).dragTo(win.locator("[data-column='Publicado']"));
  await expect(win.locator("[data-column='Publicado'] [data-card]")).toHaveCount(1);
  await board().click();

  // A week goes by: on disk, everything of the cycles is moved a week back. Their names are their first day.
  const project = join(root, readdirSync(root).find((d) => d.startsWith("p"))!);
  const cycles = readdirSync(join(project, "ciclos")).sort();
  expect(cycles).toHaveLength(2);
  const id = (days: number) => `c${iso(days).replace(/-/g, "")}`;
  for (const [i, file] of cycles.entries()) {
    const text = readFileSync(join(project, "ciclos", file), "utf-8");
    rmSync(join(project, "ciclos", file));
    writeFileSync(join(project, "ciclos", `${id(i * 7 - 7)}.md`), text
      .replace(/^id: .*$/m, `id: ${id(i * 7 - 7)}`).replace(/^start: .*$/m, `start: ${iso(i * 7 - 7)}`).replace(/^end: .*$/m, `end: ${iso(i * 7 - 1)}`));
  }
  for (const file of readdirSync(join(project, "issues"))) {
    const text = readFileSync(join(project, "issues", file), "utf-8");
    writeFileSync(join(project, "issues", file), text.replace(`cycle: ${id(0)}`, `cycle: ${id(-7)}`).replace(`cycle: ${id(7)}`, `cycle: ${id(0)}`));
  }

  await win.locator("aside[class*='w-[240px]']").getByRole("button", { name: /Campaña de verano/ }).click();
  await tab("Planificar").click();
  await expect(list("Ciclo 2")).toContainText("actual");
  await expect.poll(() => titles("Ciclo 2")).toEqual(["Definir el objetivo y el público", "Contratar la imprenta"]);
  await expect(list("Ciclo 2").getByTitle("Pasó 1 vez al ciclo siguiente sin terminar")).toHaveCount(1);
  await expect(list("Ciclo 3")).toContainText("próximo");
  await win.getByText("Ciclos anteriores (1)").click();
  await expect(win.getByText("1/2 terminadas")).toBeVisible();
  await expect(win.getByText("Tener el anuncio listo")).toBeVisible();
});

test("NV-PM-004 a project without cycles is as before, and can start and stop using them", async () => {
  await board().click();
  await win.locator("main").getByRole("button", { name: "Nuevo proyecto" }).click();
  await win.getByRole("dialog", { name: "Nuevo proyecto" }).getByRole("button", { name: /En blanco/ }).click();
  await win.getByLabel("Nombre", { exact: true }).fill("Casa");
  await win.getByRole("button", { name: "Crear proyecto" }).click();
  await tab("Planificar").click();
  await list("Backlog").getByLabel("Añadir tarea a Backlog").fill("Pintar");
  await win.keyboard.press("Enter");
  await expect.poll(() => titles("Backlog")).toEqual(["Pintar"]);
  await tab("Tablero").click();
  await expect(win.getByLabel("Ciclo", { exact: true })).toHaveCount(0);
  await expect(win.locator("[data-card]")).toHaveCount(1);

  await tab("Planificar").click();
  await win.getByRole("button", { name: "Empezar", exact: true }).click();
  await win.getByLabel("Ciclo de CAS-1", { exact: true }).selectOption({ label: "Ciclo 1 · actual" });
  await expect.poll(() => titles("Ciclo 1")).toEqual(["Pintar"]);
  await win.getByRole("button", { name: "Dejar de usar ciclos" }).click();
  await win.getByRole("button", { name: "Dejar de usarlos" }).click();
  await expect(win.getByRole("heading", { name: "Trabaja por ciclos" })).toBeVisible();
  await expect.poll(() => titles("Backlog")).toEqual(["Pintar"]);
});

const nav = (name: string) => win.locator("aside[class*='w-[240px]']").getByRole("button", { name, exact: true });
const task = () => win.getByRole("dialog", { name: "Detalle de la tarea" });
async function pick(field: string, option: RegExp) {
  await task().getByTitle(field, { exact: true }).click();
  await win.getByRole("option", { name: option }).click();
}

test("NV-PM-005 a task has a person, waits for another one, and keeps what is said and what changes", async () => {
  await list("Backlog").getByLabel("Añadir tarea a Backlog").fill("Comprar la pintura");
  await win.keyboard.press("Enter");
  await expect.poll(() => titles("Backlog")).toHaveLength(2);
  await win.getByRole("button", { name: "Personas", exact: true }).click();
  const people = win.getByRole("dialog", { name: "Personas de Casa" });
  await people.getByLabel("Tu nombre").fill("Dylan");
  await win.keyboard.press("Enter");
  await expect(people.getByLabel("Nombre de Dylan")).toBeVisible();
  await people.getByLabel("Nombre de otra persona").fill("Ana");
  await win.keyboard.press("Enter");
  await expect(people.getByLabel("Nombre de Ana")).toBeVisible();
  await people.getByRole("button", { name: "Listo" }).click();

  await list("Backlog").getByRole("button", { name: "Pintar" }).click();
  await pick("Responsable", /Dylan/);
  await pick("Añadir a qué espera", /Comprar la pintura/);
  await task().getByLabel("Escribir un comentario").fill("¿De qué color?");
  await task().getByRole("button", { name: "Comentar" }).click();
  await expect(task().getByText("¿De qué color?")).toBeVisible();
  await task().getByRole("button", { name: "Guardar", exact: true }).click();
  await task().getByText(/^Historial/).click();
  await expect(task().getByText("Dylan puso el responsable: Dylan")).toBeVisible();
  await expect(task().getByText("Dylan puso a qué espera: CAS-2")).toBeVisible();
  await win.keyboard.press("Escape");
  await expect(task()).toHaveCount(0);
  await expect(list("Backlog").locator("[data-task]", { hasText: "Pintar" })).toContainText("🔒 CAS-2");
});

test("NV-PM-006 «Mi trabajo» gathers what needs attention from every project", async () => {
  await nav("Mi trabajo").click();
  await expect(list("Bloqueadas")).toContainText("Pintar");
  await expect(list("En este ciclo")).toContainText("Definir el objetivo y el público");

  // Once what it waited for is finished, it is not blocked any more.
  await win.locator("aside[class*='w-[240px]']").getByRole("button", { name: /Casa/ }).click();
  await tab("Lista").click();
  await win.getByLabel("Hecha: Comprar la pintura").check();
  await expect(win.getByLabel("Hecha: Comprar la pintura")).toBeChecked();
  await nav("Mi trabajo").click();
  await expect(list("En este ciclo")).toBeVisible();
  await expect(list("Bloqueadas")).toHaveCount(0);

  await list("En este ciclo").getByRole("button", { name: /Contratar la imprenta/ }).click();
  await expect(task()).toContainText("Contratar la imprenta");
  await win.keyboard.press("Escape");
  await expect(tab("Resumen")).toBeVisible();
});
