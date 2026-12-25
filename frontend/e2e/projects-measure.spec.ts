// Planning and measuring a software project in the real app: versions, limits, cycles that end, charts and road map.
import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));
const env = sandboxEnv();
let app: ElectronApplication;
let win: Page;

const tab = (name: string) => win.getByRole("tab", { name, exact: true });
const dialog = (name: string | RegExp) => win.getByRole("dialog", { name });
const versionCard = (name: string) => win.getByRole("region", { name: `Versión ${name}`, exact: true });
const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Where the only project of the vault is. */
const projectDir = (from = env.NV_E2E_HOME): string => {
  const found = (readdirSync(from, { recursive: true }) as string[]).find((f) => /proyectos[\\/][^\\/]+[\\/]ciclos$/.test(f));
  return dirname(join(from, found!));
};
const create = async (title: string, fields: Record<string, string>) => {
  await win.getByRole("button", { name: "Crear tarea" }).click();
  const form = dialog(/^Crear tarea en/);
  await form.getByLabel("Título").fill(title);
  for (const [label, value] of Object.entries(fields)) {
    const field = form.getByLabel(new RegExp(`^${label}`));
    await field.selectOption(label === "Ciclo" ? { index: 1 } : value);
  }
  await form.getByRole("button", { name: "Crear", exact: true }).click();
  await win.getByRole("dialog", { name: "Detalle de la tarea" }).waitFor();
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
  await win.getByLabel(/^Empezar con/).uncheck();
  await win.getByLabel("Ciclos de trabajo").selectOption("1");
  await win.getByLabel("Nombre", { exact: true }).fill("Tienda");
  await win.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(tab("Versiones")).toBeVisible();
});
test.afterAll(async () => { await app?.close(); });

test("NV-PV-001 a version gathers tasks, writes its notes and hands over what is left", async () => {
  await tab("Versiones").click();
  for (const name of ["1.0", "1.1"]) {
    await win.getByRole("button", { name: "Nueva versión" }).click();
    await dialog("Nueva versión").getByLabel("Nombre").fill(name);
    await dialog("Nueva versión").getByRole("button", { name: "Crear versión" }).click();
    await expect(versionCard(name)).toBeVisible();
  }
  await create("Pagar con tarjeta", { Tipo: "Historia", Puntos: "5", Ciclo: "", Versión: "1.0", Estado: "Hecho" });
  await create("Recibos", { Tipo: "Historia", Puntos: "8", Ciclo: "", Estado: "En curso" });
  await versionCard("1.0").getByLabel("Añadir tarea a la 1.0").selectOption({ label: "TIE-2 Recibos" });
  await expect(versionCard("1.0")).toContainText("1/2 terminadas");
  await expect(versionCard("1.0")).toContainText("5/13 puntos");
  await win.screenshot({ path: test.info().outputPath("versions.png") });

  await versionCard("1.0").getByRole("button", { name: "Notas" }).click();
  await expect(win.getByLabel("Notas de la versión")).toHaveValue("# 1.0\n\n## Novedades\n\n- Pagar con tarjeta (TIE-1)\n");
  await win.getByRole("button", { name: "Copiar" }).click();
  await expect(win.getByText("Notas copiadas.")).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain("- Pagar con tarjeta (TIE-1)");
  await win.getByRole("button", { name: "Cerrar", exact: true }).last().click();

  await versionCard("1.0").getByRole("button", { name: "Publicar" }).click();
  await dialog("Publicar 1.0").getByLabel(/^Queda 1 tarea/).selectOption({ label: "A la 1.1" });
  await dialog("Publicar 1.0").getByRole("button", { name: "Publicar" }).click();
  await expect(versionCard("1.0")).toContainText("Publicada el");
  await expect(versionCard("1.0")).toContainText("1/1 terminadas");
  await expect(versionCard("1.1")).toContainText("Recibos");
});

test("NV-PV-002 a column over its limit warns, whatever the filters hide", async () => {
  await win.getByRole("button", { name: "Editar proyecto…" }).click();
  await dialog("Editar proyecto").getByLabel("Máximo de tareas en En curso").fill("1");
  await dialog("Editar proyecto").getByRole("button", { name: "Guardar" }).click();
  await tab("Tablero").click();
  const doing = win.locator("[data-column='En curso'] header");
  await expect(doing).toContainText("máx. 1");
  await expect(doing).not.toContainText("⚠");
  await create("Cupones", { Estado: "En curso", Puntos: "3" });
  await expect(doing).toContainText("⚠ máx. 1");
  await win.screenshot({ path: test.info().outputPath("limit.png") });
  await win.getByPlaceholder("Buscar tareas…").fill("Cupones");
  await expect(win.locator("[data-card]")).toHaveCount(1);
  await expect(doing).toContainText("⚠ máx. 1");
  await win.getByPlaceholder("Buscar tareas…").fill("");
});

test("NV-PV-003 closed cycles give the capacity, the velocity and what to change", async () => {
  // Two cycles that ended before, as another device would have left them.
  const dir = join(projectDir(), "ciclos");
  mkdirSync(dir, { recursive: true });
  const sample = readFileSync(join(dir, readdirSync(dir).sort()[0]!), "utf-8");
  for (const [weeks, points] of [[2, 4], [1, 6]] as const) {
    const id = `c${day(-7 * weeks).replaceAll("-", "")}`;
    const fields = [`id: ${id}`, `number: ${3 - weeks}`, `start: ${day(-7 * weeks)}`, `end: ${day(-7 * weeks + 6)}`, `closed: ${day(-7 * weeks + 7)}`, "total: 4", "finished: 3", "points: 9", `points_done: ${points}`];
    writeFileSync(join(dir, `${id}.md`), `---\n${fields.join("\n")}\n---\n${sample.split("---").slice(2).join("---").trimStart()}`);
  }
  await tab("Planificar").click();
  await win.getByLabel("Añadir tarea a Backlog").fill("Otra");
  await win.keyboard.press("Enter");
  await expect(win.getByText("Sueles terminar 5 puntos por ciclo y aquí hay 16.")).toBeVisible();

  await win.getByRole("button", { name: "Anotar qué salió bien y qué cambiar" }).click();
  await dialog("Retrospectiva del ciclo 2").getByLabel("Qué salió bien").fill("Dos entregas");
  await dialog("Retrospectiva del ciclo 2").getByLabel("Qué cambiar en el próximo").fill("Probar antes de juntar");
  await dialog("Retrospectiva del ciclo 2").getByRole("button", { name: "Guardar" }).click();
  await expect(win.getByText(/Del ciclo 2, qué cambiar:/)).toBeVisible();
  await win.getByText("Ciclos anteriores (2)").click();
  await expect(win.getByText("Dos entregas")).toBeVisible();
  await win.screenshot({ path: test.info().outputPath("plan.png") });

  await tab("Resumen").click();
  await expect(win.getByText("Puntos terminados en cada ciclo")).toBeVisible();
  await expect(win.getByText("En puntos, al final de cada día")).toBeVisible();
  await expect(win.getByText("La mitad se termina el mismo día.")).toBeVisible();
  await win.screenshot({ path: test.info().outputPath("charts.png") });
});

test("NV-PV-004 the road map places the epics by their own dates or by their tasks", async () => {
  await tab("Épicas").click();
  for (const title of ["Pagos", "Cuentas"]) {
    await win.getByRole("button", { name: "Nueva épica" }).click();
    await dialog(/^Crear tarea en/).getByLabel("Título").fill(title);
    await dialog(/^Crear tarea en/).getByRole("button", { name: "Crear", exact: true }).click();
    await win.getByRole("dialog", { name: "Detalle de la tarea" }).waitFor();
    await win.keyboard.press("Escape");
  }
  await win.getByRole("button", { name: "Crear tarea" }).click();
  const form = dialog(/^Crear tarea en/);
  await form.getByLabel("Título").fill("Devoluciones");
  await form.getByLabel("Padre").selectOption({ index: 1 });
  await form.getByLabel(/^Ciclo/).selectOption({ index: 1 });
  await form.getByRole("button", { name: "Crear", exact: true }).click();
  await win.getByRole("dialog", { name: "Detalle de la tarea" }).waitFor();
  await win.keyboard.press("Escape");
  await win.getByRole("button", { name: "Hoja de ruta" }).click();
  const map = win.getByRole("region", { name: "Hoja de ruta" });
  await expect(map.getByRole("button", { name: /^Pagos, / })).toBeVisible();
  await expect(map).toContainText("Sin fechas todavía: Cuentas");
  await win.screenshot({ path: test.info().outputPath("road.png") });
});

test("NV-PV-005 a project that is not of software has none of this", async () => {
  await win.getByRole("button", { name: "Editar proyecto…" }).click();
  await dialog("Editar proyecto").getByLabel(/^Proyecto de software/).uncheck();
  await expect(dialog("Editar proyecto").getByLabel("Máximo de tareas en En curso")).toHaveCount(0);
  await dialog("Editar proyecto").getByRole("button", { name: "Guardar" }).click();
  await expect(tab("Submetas")).toBeVisible();
  await expect(tab("Versiones")).toHaveCount(0);
  await expect(win.getByRole("button", { name: "Hoja de ruta" })).toHaveCount(0);
  await tab("Tablero").click();
  await expect(win.locator("[data-column='En curso'] header")).not.toContainText("máx.");
  await tab("Resumen").click();
  await expect(win.getByText("Velocidad", { exact: true })).toHaveCount(0);
});
