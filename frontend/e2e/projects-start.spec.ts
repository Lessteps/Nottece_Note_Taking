// A new project in the real app: what is chosen, what is seen before creating it, and what is there after.
import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { contrastCheck, openLight } from "./contrast";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));
const shots = process.env.NV_SHOTS;
let app: ElectronApplication;
let win: Page;
const dialog = () => win.getByRole("dialog", { name: "Nuevo proyecto" });
const preview = () => dialog().getByRole("region", { name: "Así va a quedar" });
const tab = (name: string) => win.getByRole("tab", { name, exact: true });
const shot = async (name: string) => { if (shots) await win.screenshot({ path: join(shots, `${name}.png`) }); };

test.beforeAll(async () => {
  app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env: sandboxEnv() });
  win = await app.firstWindow();
  await win.setViewportSize({ width: 1440, height: 860 });
  await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
  await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Proyectos" }).click();
});
test.afterAll(async () => { await app?.close(); });

test("NV-PN-001 the first project starts from the empty home, and its tasks count back from the day of the event", async () => {
  await win.getByRole("button", { name: "Tablero", exact: true }).click();
  await expect(win.locator("main").getByRole("heading", { name: "¿Qué vas a empezar?" })).toBeVisible();
  await shot("home");
  await win.locator("main").getByRole("button", { name: /Evento/ }).click();
  await dialog().getByLabel("Nombre", { exact: true }).fill("Boda de Ana");
  await dialog().getByLabel("¿Qué quieres lograr?").fill("Todo confirmado una semana antes");
  await dialog().getByLabel("Día del evento").fill("2099-06-30");
  await expect(preview()).toContainText("Boda de Ana");
  await expect(preview()).toContainText("21 may 2099");
  await shot("evento");
  await dialog().getByRole("button", { name: "Crear proyecto" }).click();

  await tab("Tablero").click();
  await expect(win.locator("[data-column='Por hacer'] [data-card]")).toHaveCount(6);
  await expect(win.locator("[data-card]").filter({ hasText: "Enviar las invitaciones" })).toContainText("31 may 2099");
  await win.getByRole("button", { name: "Editar proyecto…" }).click();
  const form = win.getByRole("dialog", { name: "Editar proyecto" });
  await expect(form.getByLabel("Descripción")).toHaveValue("Todo confirmado una semana antes");
  await expect(form.getByText("Reglas automáticas (3)")).toBeVisible();
  await form.getByRole("button", { name: "Cancelar" }).click();
});

test("NV-PN-002 the preview follows what is changed, and the template can be another one", async () => {
  await win.locator("aside").getByRole("button", { name: "Nuevo proyecto" }).click();
  await shot("gallery");
  await dialog().getByRole("button", { name: /Software/ }).click();
  await dialog().getByLabel("Nombre", { exact: true }).fill("Tienda");
  await shot("software");
  await dialog().getByText("Columnas y más opciones").click();
  await dialog().getByLabel("Columna 3", { exact: true }).fill("Pruebas");
  await expect(preview()).toContainText("Pruebas");
  await expect(dialog()).toContainText("pasa a «Pruebas»");
  await shot("software-more");
  await dialog().getByRole("button", { name: "Cambiar plantilla" }).click();
  await dialog().getByRole("button", { name: /Marketing/ }).click();
  await expect(dialog().getByLabel("Nombre", { exact: true })).toHaveValue("Tienda");
  await expect(preview()).toContainText("Publicado");
  await dialog().getByLabel(/^Empezar con/).uncheck();
  await shot("marketing");
  await dialog().getByRole("button", { name: "Crear proyecto" }).click();
  await tab("Tablero").click();
  await expect(win.locator("[data-column]")).toHaveCount(5);
  await expect(win.locator("[data-card]")).toHaveCount(0);
  await win.getByRole("button", { name: "Crear tarea" }).click();
  await expect(win.getByRole("dialog").getByLabel("Tipo").getByRole("option", { name: /Publicación/ })).toHaveCount(1);
});

test("NV-PN-003 every template can be read in the light theme", async () => {
  test.setTimeout(180_000);
  const light = await openLight();
  try {
    const { check, failures } = contrastCheck(light.page);
    await light.rail.getByRole("button", { name: "Proyectos" }).click();
    await light.page.locator("main").getByRole("button", { name: "Nuevo proyecto" }).click();
    const form = light.page.getByRole("dialog", { name: "Nuevo proyecto" });
    await check("plantillas");
    if (shots) await light.page.screenshot({ path: join(shots, "light-gallery.png") });
    for (const name of ["Software", "Marketing", "Diseño", "Clientes", "Clases", "Evento", "Personal", "En blanco"]) {
      await form.getByRole("button", { name: new RegExp(`${name}`) }).first().click();
      await check(name);
      if (shots && name === "Personal") await light.page.screenshot({ path: join(shots, "light-personal.png") });
      await form.getByRole("button", { name: "Cambiar plantilla" }).click();
    }
    expect(failures()).toEqual([]);
  } finally {
    await light.app.close();
  }
});
