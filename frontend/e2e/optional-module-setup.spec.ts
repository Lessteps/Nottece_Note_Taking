import { expect, test } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");
const artifact = join(frontend, "..", "module-packages", "acta-reunion.nvmodule");

for (const previousSelection of [false, true]) {
  test(`arranque sin módulos ni asistente (${previousSelection ? "selección antigua" : "perfil limpio"})`, async () => {
    const env = sandboxEnv();
    const profile = join(env.NV_E2E_HOME, ".notevault");
    const installed = join(profile, "module-packages", "acta-reunion.pkg");
    if (previousSelection) {
      mkdirSync(profile, { recursive: true });
      writeFileSync(join(profile, "optional-module-setup-v1"), "selected");
    }
    const app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu"], cwd: frontend, env });
    try {
      const page = await app.firstWindow();
      await expect(page.getByRole("button", { name: "Nueva Nota", exact: true })).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Elige tus módulos" })).toHaveCount(0);
      expect(existsSync(installed)).toBe(false);
      await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
      const panel = page.getByRole("article", { name: "Acta de reunión", exact: true });
      const install = panel.getByRole("button", { name: "Instalar", exact: true });
      await expect(panel.getByText("No instalado", { exact: true })).toBeVisible();

      await app.evaluate(() => { globalThis.fetch = async () => new Response(null, { status: 404 }); });
      await install.click();
      await expect(panel.getByRole("alert")).toHaveText("Este módulo aún no está disponible en el catálogo. Puedes instalarlo desde un archivo oficial.");
      expect(existsSync(installed)).toBe(false);
      if (previousSelection) return;

      await app.evaluate((_electron, bytes) => {
        globalThis.fetch = async (url) => {
          if (String(url) !== "https://github.com/Lessteps/Nottece_Note_Taking/releases/download/module-acta-reunion-v1/acta-reunion-v1.nvmodule") {
            throw new Error(`URL de catálogo inesperada: ${String(url)}`);
          }
          return new Response(Uint8Array.from(bytes));
        };
      }, Array.from(readFileSync(artifact)));
      await install.click();
      await expect(panel.getByText("Activo", { exact: true })).toBeVisible();
      expect(readFileSync(installed)).toEqual(readFileSync(artifact));
    } finally {
      try { await app.close(); } finally { rmSync(env.NV_E2E_HOME, { recursive: true, force: true }); }
    }
  });
}
