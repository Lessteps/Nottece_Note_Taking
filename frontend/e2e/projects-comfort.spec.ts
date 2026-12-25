// Working faster in any project, in the real app: own types and fields, saved filters and changes in several tasks at once.
import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));
const env = sandboxEnv();
let app: ElectronApplication;
let win: Page;

const tab = (name: string) => win.getByRole("tab", { name, exact: true });
const dialog = (name: string | RegExp) => win.getByRole("dialog", { name });
const card = (title: string) => win.locator("main").getByText(title, { exact: true });
const many = () => win.getByRole("toolbar", { name: "Cambiar las tareas elegidas" });
const create = async (title: string, type = "Tarea") => {
  await win.getByRole("button", { name: "Crear tarea" }).click();
  const form = dialog(/^Crear tarea en/);
  await form.getByLabel("Título").fill(title);
  await form.getByLabel(/^Tipo/).selectOption(type);
  await form.getByRole("button", { name: "Crear", exact: true }).click();
  await dialog("Detalle de la tarea").waitFor();
};
const close = async () => {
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
  await win.getByRole("dialog", { name: "Nuevo proyecto" }).getByRole("button", { name: /En blanco/ }).click();
  await win.getByLabel("Nombre", { exact: true }).fill("Agencia");
  await win.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(tab("Tablero")).toBeVisible();
});
test.afterAll(async () => { await app?.close(); });

test("NV-PC-001 a project has types and fields of its own", async () => {
  await win.getByRole("button", { name: "Editar proyecto…" }).click();
  const form = dialog("Editar proyecto");
  await form.getByText("Tipos y campos propios").click();
  await form.getByRole("button", { name: "Tipo", exact: true }).click();
  await form.getByLabel("Icono del tipo 1").fill("🎨");
  await form.getByLabel("Nombre del tipo 1").fill("Diseño");
  await form.getByRole("button", { name: "Campo", exact: true }).click();
  await form.getByLabel("Nombre del campo 1").fill("Canal");
  await form.getByLabel("Clase del campo 1").selectOption("list");
  await form.getByLabel("Opciones del campo 1").fill("Web, Radio");
  await form.getByLabel("En el tablero").check();
  await form.getByRole("button", { name: "Campo", exact: true }).click();
  await form.getByLabel("Nombre del campo 2").fill("Horas");
  await form.getByLabel("Clase del campo 2").selectOption("number");
  await win.screenshot({ path: test.info().outputPath("settings.png") });
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);

  await create("Cartel", "Diseño");
  const peek = dialog("Detalle de la tarea");
  await peek.getByRole("button", { name: "Canal" }).click();
  await win.getByRole("option", { name: "Radio" }).click();
  await peek.getByLabel("Horas").fill("2,5");
  await win.screenshot({ path: test.info().outputPath("task.png") });
  await close();
  await tab("Tablero").click();
  await expect(card("Cartel")).toBeVisible();
  await expect(win.getByTitle("Canal: Radio")).toBeVisible();
  await card("Cartel").click();
  await expect(peek.getByLabel("Horas")).toHaveValue("2,5");
  await close();
});

test("NV-PC-002 a filter is saved with a name and works in the board and the list", async () => {
  for (const title of ["Cuña", "Folleto"]) { await create(title); await close(); }
  await win.getByLabel("Filtrar por Canal").selectOption("Radio");
  await expect(card("Folleto")).toHaveCount(0);
  await win.getByRole("button", { name: "Guardar filtro…" }).click();
  await dialog("Guardar filtro").getByLabel("Nombre").fill("De radio");
  await dialog("Guardar filtro").getByRole("button", { name: "Guardar" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await win.screenshot({ path: test.info().outputPath("filter.png") });

  await tab("Lista").click();
  await expect(card("Cartel")).toBeVisible();
  await expect(card("Folleto")).toHaveCount(0);
  await win.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(card("Folleto")).toBeVisible();
  await win.getByLabel("Filtros guardados").selectOption({ label: "De radio" });
  await expect(card("Folleto")).toHaveCount(0);
  await win.getByRole("button", { name: "Olvidar «De radio»" }).click();
  await expect(win.getByLabel("Filtros guardados")).toHaveCount(0);
  await win.getByRole("button", { name: "Quitar filtros" }).click();
});

test("NV-PC-003 several tasks are changed and deleted at once", async () => {
  await tab("Lista").click();
  await win.getByRole("button", { name: "Elegir varias" }).click();
  await win.getByLabel("Elegir: Cuña").check();
  await win.getByLabel("Elegir: Folleto").check();
  await many().getByLabel("Prioridad de las elegidas").selectOption({ label: "Urgente" });
  await expect(win.getByText("2 tareas cambiadas.").first()).toBeVisible();
  await many().getByLabel("Añadir etiqueta a las elegidas").fill("campaña");
  await win.keyboard.press("Enter");
  await expect(many().getByLabel("Quitar etiqueta de las elegidas")).toBeVisible();
  await win.screenshot({ path: test.info().outputPath("many.png") });
  // Only what is seen can be changed.
  await win.getByLabel("Filtrar por etiqueta").selectOption("campaña");
  await win.getByPlaceholder("Buscar tareas…").fill("Folleto");
  await expect(many()).toContainText("1 elegida");
  await many().getByRole("button", { name: "Eliminar" }).click();
  await win.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await win.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(card("Folleto")).toHaveCount(0);
  await expect(card("Cuña")).toBeVisible();
  await win.getByRole("button", { name: "Terminar" }).click();
  await expect(win.getByLabel("Hecha: Cuña")).toBeVisible();
});
