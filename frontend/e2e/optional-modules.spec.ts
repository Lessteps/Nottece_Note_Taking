import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");
const artifact = join(frontend, "..", "module-packages", "acta-reunion.nvmodule");

function createNoteViaBridge() {
  const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
  return nv.invoke("optional_module_create_note", []);
}

test("la plantilla oficial se instala, configura y quita sin borrar las notas", async () => {
  const env = sandboxEnv();
  const launch = () => electron.launch({ args: [".", "--no-sandbox", "--disable-gpu"], cwd: frontend, env });
  const installedFile = join(env.NV_E2E_HOME, ".notevault", "module-packages", "acta-reunion.pkg");
  const note = join(env.NV_E2E_HOME, "NoteVault", "Reunión de equipo.md");
  let app: Awaited<ReturnType<typeof launch>> | undefined;
  const openModules = async (instance: Awaited<ReturnType<typeof launch>>) => {
    const page = await instance.firstWindow();
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    const panel = page.getByRole("article", { name: "Acta de reunión", exact: true });
    return { page, panel };
  };

  try {
    app = await launch();
    let { page, panel } = await openModules(app);
    await expect(panel.getByText("No instalado", { exact: true })).toBeVisible();
    expect(existsSync(installedFile)).toBe(false);
    await expect(page.evaluate(createNoteViaBridge)).rejects.toThrow(/Instala el módulo/);
    await panel.getByLabel("Importar archivo oficial").setInputFiles({
      name: "acta-reunion.nvmodule",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(readFileSync(artifact).length),
    });
    await expect(panel.getByRole("alert")).toContainText("integridad");
    expect(existsSync(installedFile)).toBe(false);
    await panel.getByLabel("Importar archivo oficial").setInputFiles(artifact);
    await expect(panel.getByText("Activo", { exact: true })).toBeVisible();
    expect(readFileSync(installedFile)).toEqual(readFileSync(artifact));
    await panel.getByLabel("Título predeterminado").fill("Reunión de equipo");
    await panel.getByRole("button", { name: "Guardar título" }).click();
    await expect(panel.getByText("Título guardado", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Crear acta" }).click();
    await expect(panel).toBeHidden();
    await expect.poll(() => existsSync(note)).toBe(true);
    const content = readFileSync(note, "utf8");
    expect(content).toContain("# Reunión de equipo");
    expect(content).toContain("## Acuerdos");

    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    await panel.getByRole("button", { name: "Desactivar", exact: true }).click();
    await expect(panel.getByText("Desactivado", { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Crear acta" })).toHaveCount(0);
    await expect(page.evaluate(createNoteViaBridge)).rejects.toThrow(/Activa el módulo/);
    expect(existsSync(installedFile)).toBe(true);
    await panel.getByRole("button", { name: "Desinstalar", exact: true }).click();
    await expect(panel.getByText("No instalado", { exact: true })).toBeVisible();
    expect(existsSync(installedFile)).toBe(false);
    await app.close();
    app = undefined;

    app = await launch();
    ({ panel } = await openModules(app));
    await expect(panel.getByText("No instalado", { exact: true })).toBeVisible();
    await panel.getByLabel("Importar archivo oficial").setInputFiles(artifact);
    await panel.getByRole("button", { name: "Activar", exact: true }).click();
    await expect(panel.getByLabel("Título predeterminado")).toHaveValue("Reunión de equipo");
    expect(readFileSync(note, "utf8")).toBe(content);
  } finally {
    try { await app?.close(); } finally { rmSync(env.NV_E2E_HOME, { recursive: true, force: true }); }
  }
});
