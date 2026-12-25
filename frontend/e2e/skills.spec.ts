import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { sandboxEnv } from "./helpers";

// Configuración > Instrucciones: ver, editar, guardar con historial (máx. 3), recuperar, pedir cambios y añadir las propias. Electron real, vault aislada y sembrada.
const HERE = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let win: Page;
let vault = "";
const skillFile = (f: string) => join(vault, "Programación", "_skills", f);
const settings = () => win.getByRole("dialog", { name: "Configuración" });
const editor = () => settings().getByRole("textbox", { name: "Texto de la instrucción" });
const button = (name: string) => settings().getByRole("button", { name, exact: true });
const theory = () => readFileSync(skillFile("resumen_teorico_skill.md"), "utf8");
const history = () => readdirSync(join(vault, ".notevault", "skills_history", "Programación", "theory"));

test.beforeAll(async () => {
  const env = sandboxEnv();
  vault = join(env.NV_E2E_HOME!, "NoteVault");
  mkdirSync(join(vault, "Programación", "_skills"), { recursive: true });
  writeFileSync(join(vault, "Programación", "Programación.resumen.md"), "---\nsubject: programming\ntitle: Programación\n---\n# P\n");
  for (const f of ["resumen_teorico_skill.md", "mapa_skill.md", "practica_skill.md"]) writeFileSync(skillFile(f), `# ${f}\nversion 0\n`);
  app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env });
  win = await app.firstWindow();
  await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
  await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Notas" }).click();
});
test.afterAll(async () => { await app?.close(); });

test("SK-001 las instrucciones están en Configuración, debajo de Inteligencia artificial, y no en la barra derecha", async () => {
  await expect(win.locator("aside[aria-label='Acceso panel lateral']").getByRole("button", { name: "Asistente IA" })).toBeVisible();
  await expect(win.locator("aside[aria-label='Acceso panel lateral']").getByRole("button", { name: "Skills" })).toHaveCount(0);
  await win.keyboard.press("Control+,");
  await expect(settings().getByRole("heading", { name: "General" })).toBeVisible();
  const nav = settings().getByRole("navigation").getByRole("button");
  await expect(nav.filter({ hasText: "Instrucciones" })).toHaveCount(0);
  await nav.filter({ hasText: "Inteligencia artificial" }).click();
  const names = await nav.allTextContents();
  expect(names.slice(names.indexOf("Inteligencia artificial")).slice(0, 3)).toEqual(["Inteligencia artificial", "Permisos", "Instrucciones"]);
  await settings().getByRole("navigation").getByRole("button", { name: "Instrucciones" }).click();
  await expect(settings().getByRole("tab")).toHaveText(["Notas", "Mapas", "Práctica", "Ejercicios", "Temario", "Subtemas"]);
  await expect(editor()).toHaveValue(/version 0/);
  await expect(button("Guardar")).toBeDisabled();
});

test("SK-002 guardar escribe en la vault y conserva solo las 3 versiones anteriores", async () => {
  for (const n of [1, 2, 3, 4, 5]) {
    await editor().fill(`# resumen\nversion ${n}\n`);
    await button("Guardar").click();
    await expect.poll(theory).toContain(`version ${n}`);
    await win.waitForTimeout(1100); // los nombres de versión llevan segundos
  }
  await expect(settings().getByTestId("instruction-past")).toHaveCount(3);
  expect(history()).toHaveLength(3);
});

test("SK-003 una versión anterior y el texto original vuelven al editor, y solo «Guardar» los usa", async () => {
  await settings().getByTestId("instruction-past").first().getByRole("button", { name: "Recuperar" }).click();
  await expect(editor()).toHaveValue(/version 4/);
  expect(theory()).toContain("version 5");
  await button("Guardar").click();
  await expect.poll(theory).toContain("version 4");
  await button("Recuperar").last().click();
  await expect(editor()).toHaveValue(/domain: programming/);
  expect(theory()).toContain("version 4");
});

test("SK-004 lo que no se guardó sigue ahí al cerrar la ventana, y no se mezcla con otro texto", async () => {
  await editor().fill("borrador de notas");
  await settings().getByTestId("instruction-canvas").click();
  await expect(editor()).toHaveValue(/mapa_skill/);
  await win.keyboard.press("Escape");
  await expect(settings()).toHaveCount(0);
  await win.keyboard.press("Control+,");
  await settings().getByRole("navigation").getByRole("button", { name: "Inteligencia artificial" }).click();
  await settings().getByRole("navigation").getByRole("button", { name: "Instrucciones" }).click();
  await expect(editor()).toHaveValue("borrador de notas");
  await button("Descartar").click();
  await expect(editor()).toHaveValue(/version 4/);
});

test("SK-005 pedir un cambio como prompt copia el texto con la petición; sin IA configurada, «Proponer» lo explica y no toca nada", async () => {
  await settings().getByTestId("instruction-canvas").click();
  await settings().getByRole("textbox", { name: "Qué quieres cambiar" }).fill("Que cada panel del mapa tenga un título corto");
  await button("Copiar prompt").click();
  await expect(settings().getByTestId("instruction-status")).toContainText("Prompt copiado");
  const clip = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(clip).toContain("Que cada panel del mapa tenga un título corto");
  expect(clip).toContain("mapa_skill"); // el texto actual va incrustado
  await button("Proponer con la IA").click();
  await expect(settings().getByTestId("instruction-status")).toContainText("La IA de la app no pudo responder", { timeout: 15_000 });
  expect(readFileSync(skillFile("mapa_skill.md"), "utf8")).toContain("version 0");
});

test("SK-006 una instrucción propia se agrega y se elimina", async () => {
  const own = join(vault, ".notevault", "skills", "Programación", "Ejemplos simples.md");
  await button("Agregar").click();
  await settings().getByRole("textbox", { name: "Nombre de la instrucción" }).fill("Ejemplos simples");
  await settings().getByRole("textbox", { name: "Tu instrucción" }).fill("Usa ejemplos de fútbol");
  await button("Guardar instrucción").click();
  await expect.poll(() => existsSync(own) && readFileSync(own, "utf8")).toContain("fútbol");
  await button("Eliminar Ejemplos simples").click();
  await win.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(settings().getByTestId("own-instruction")).toHaveCount(0);
  expect(existsSync(own)).toBe(false);
});
