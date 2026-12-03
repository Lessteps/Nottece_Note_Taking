import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));

test("NV-N-003 una ventana estrecha conserva espacio para escribir y autoguardar", async () => {
  const env = sandboxEnv();
  const app = await electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    cwd: join(HERE, ".."),
    env,
  });
  try {
    const win = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(900, 700));
    await win.locator('nav[aria-label="Módulos"]').getByRole("button", { name: "Notas", exact: true }).click();
    await win.keyboard.press("Control+P");
    await win.getByPlaceholder(/Busca una nota por nombre/).fill("Nota estrecha E2E");
    await win.getByRole("button", { name: "Crear nota «Nota estrecha E2E»" }).waitFor();
    await win.keyboard.press("Enter");
    const editor = win.locator(".cm-content");
    await expect(editor).toBeVisible();
    await expect.poll(async () => (await editor.boundingBox())?.width ?? 0).toBeGreaterThan(100);
    await editor.click();
    await win.keyboard.press("Control+End");
    await win.keyboard.type("\nTexto conservado en ventana estrecha.");
    await expect.poll(() => readFileSync(join(env.NV_E2E_HOME, "NoteVault", "Nota estrecha E2E.md"), "utf8"))
      .toContain("Texto conservado en ventana estrecha.");
    await win.screenshot({ path: test.info().outputPath("narrow-editor.png") });
  } finally {
    await app.close();
  }
});
