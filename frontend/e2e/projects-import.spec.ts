// A project made from an export of Jira, and an epic made from an idea, in the real app.
import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let win: Page;
const dialog = (name: string | RegExp) => win.getByRole("dialog", { name });
const main = () => win.locator("main");
const csv = (name: string, text: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) });

test.beforeAll(async () => {
  app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env: sandboxEnv() });
  win = await app.firstWindow();
  await win.setViewportSize({ width: 1600, height: 900 });
  await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
  await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Proyectos" }).click();
});
test.afterAll(async () => { await app?.close(); });

test("NV-PI-001 an export of Jira becomes a project with its keys", async () => {
  await win.getByRole("button", { name: "Importar de Jira o CSV…" }).click();
  const form = dialog("Importar proyecto");
  await form.getByLabel("Archivo CSV").setInputFiles(csv("jira.csv", `Summary,Issue key,Issue id,Issue Type,Status,Project name,Priority,Assignee,Due date,Labels,Labels,Description,Custom field (Story Points),Parent
Pagos,WEB-1,1,Epic,In Progress,Tienda web,High,,,,,,,
Pagar con tarjeta,WEB-2,2,Story,Closed,Tienda web,Highest,Ana Ruiz,30/Apr/26 12:00 AM,web,pagos,"h2. Meta",5.0,1
Recibos,WEB-6,6,Story,To Do,Tienda web,Medium,Leo,,,,,3.0,1
Caché,WEB-7,7,Spike,Done,Tienda web,Medium,,,,,,,
`));
  await expect(form.getByLabel("Nombre del proyecto")).toHaveValue("Tienda web");
  await expect(form.getByLabel("Lo que se va a crear")).toContainText("Se conservan, como WEB-1");
  await expect(form.getByLabel("Lo que se va a crear")).toContainText("To Do → In Progress → Done");
  await win.screenshot({ path: test.info().outputPath("import.png") });
  await form.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await win.getByRole("tab", { name: "Tablero", exact: true }).click();
  await expect(main().getByText("Pagar con tarjeta", { exact: true })).toBeVisible();
  await expect(main().getByText("WEB-6")).toBeVisible();
  await win.screenshot({ path: test.info().outputPath("board.png") });
});

test("NV-PI-002 any other table is imported with the columns that are told", async () => {
  await win.getByRole("button", { name: "Proyectos", exact: true }).last().click();
  await win.getByRole("button", { name: "Importar de Jira o CSV…" }).click();
  const form = dialog("Importar proyecto");
  await form.getByLabel("Archivo CSV").setInputFiles(csv("Mudanza.csv", "Cosa;Lista\nPintar;Pendiente\nCajas;Hecho\n"));
  await expect(form.getByRole("alert")).toContainText("título");
  await form.getByLabel("Título").selectOption("Cosa");
  await expect(form.getByLabel("Lo que se va a crear")).toContainText("2, 1 terminada");
  await form.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(win.getByRole("heading", { name: "Mudanza" })).toBeVisible();
});

test("NV-PI-003 an idea becomes an epic with another AI, copying and pasting", async () => {
  await win.getByRole("button", { name: "Tienda web" }).first().click();
  await win.getByRole("tab", { name: "Épicas" }).click();
  await win.getByRole("button", { name: "Desde una idea…" }).click();
  const form = dialog("Convertir una idea en épica");
  await form.getByLabel("La idea").fill("Avisar por correo cuando llega un pedido");
  await win.screenshot({ path: test.info().outputPath("idea.png") });
  await form.getByRole("button", { name: "Copiar petición" }).click();
  await expect(win.getByText("Petición copiada")).toBeVisible();
  const asked = await app.evaluate(({ clipboard }) => clipboard.readText());
  for (const part of ["Avisar por correo", "Tienda web", "Pagos"]) expect(asked).toContain(part);

  await form.getByText("Hacerlo con otra IA").click();
  await form.getByLabel("Respuesta de la otra IA").fill("No puedo");
  await form.getByRole("button", { name: "Leer respuesta" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Respuesta de la otra IA").fill(`Aquí va:\n${JSON.stringify({ title: "Avisos", goal: "Que nadie espere sin saber", stories: [
    { title: "Correo al comprar", who: "cliente", want: "un correo al comprar", so: "saber que llegó", points: 3, priority: 3, criteria: ["Llega en un minuto", "Trae el número"] },
    { title: "Sobra", points: 1, criteria: [] },
  ] })}`);
  await form.getByRole("button", { name: "Leer respuesta" }).click();
  await form.getByLabel("Historia 2").getByRole("button", { name: "Quitar historia" }).click();
  await form.getByLabel("Título de la historia 1").fill("Correo de compra");
  await win.screenshot({ path: test.info().outputPath("epic.png") });
  await form.getByRole("button", { name: "Crear épica con 1 historia" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await expect(main().getByText("Avisos", { exact: true })).toBeVisible();
  await win.getByRole("tab", { name: "Tablero", exact: true }).click();
  await main().getByText("Correo de compra", { exact: true }).click();
  await expect(dialog("Detalle de la tarea").getByLabel("Criterio 1", { exact: true })).toHaveValue("Llega en un minuto");
  await win.keyboard.press("Escape");
});
