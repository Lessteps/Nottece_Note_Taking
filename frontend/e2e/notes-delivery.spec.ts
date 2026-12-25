import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expectPaletteGoTo, installIncluded, sandboxEnv, storeButton } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Notas viene instalado, se desinstala sin tocar la bóveda, y las notas que abren los demás se siguen viendo", async () => {
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  const stored = join(env.NV_E2E_HOME, ".notevault", "module-packages", "notas.pkg");
  const errors: string[] = [];
  const launch = async () => {
    const app = await electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
    const page = await app.firstWindow();
    page.on("pageerror", (error) => errors.push(error.message));
    // The main process is the one that downloads: any attempt fails, as without connection.
    await app.evaluate(() => { globalThis.fetch = () => Promise.reject(new Error("offline")); });
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await rail.getByRole("button", { name: "Vista General", exact: true }).waitFor();
    const open = (name: string) => rail.getByRole("button", { name, exact: true }).click();
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    /** Opens the note as any other module does. */
    const openIdeas = async () => {
      await page.keyboard.press("ControlOrMeta+P");
      const finder = page.getByRole("dialog", { name: "Abrir una nota" });
      await finder.getByRole("textbox").fill("Ideas QA");
      await finder.getByRole("button", { name: /^Ideas QA/ }).first().click();
      await expect(page.getByText("Texto de la nota QA").filter({ visible: true }).first()).toBeVisible();
    };
    const graph = page.getByRole("button", { name: "Grafo", exact: true });
    const checkWith = async () => {
      await expectPaletteGoTo(page, "Notas", true);
      await open("Notas");
      await graph.click();
      await expect(page.getByRole("img", { name: "Grafo de conocimiento" })).toBeVisible();
      await page.getByRole("button", { name: "Etiquetas", exact: true }).click();
      await expect(page.getByText(/viajeqa/).filter({ visible: true }).first()).toBeVisible();
      await openIdeas();
      await expect(graph).toBeVisible();
    };
    const checkWithout = async () => {
      await open("Vista General");
      await expect(page.getByTestId("toggle-agenda")).toBeVisible();
      await expect(rail.getByRole("button", { name: "Notas", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Nueva nota$/i })).toHaveCount(0);
      await expectPaletteGoTo(page, "Notas", false);
      await openIdeas();
      await expect(graph).toHaveCount(0);
      await page.keyboard.press("ControlOrMeta+Shift+D");
      await expect(call("daily_note")).rejects.toThrow(/método/i);
      expect(existsSync(join(vault, "Diario"))).toBe(false);
      await expect(page.getByText(/método/i)).toHaveCount(0);
    };
    return { app, page, call, openIdeas, checkWith, checkWithout, card: page.getByRole("article", { name: "Notas", exact: true }) };
  };

  let session = await launch();
  try {
    await expect(session.page.getByTestId("modules-welcome").getByRole("checkbox", { name: "Notas" })).toHaveCount(0);
    expect(existsSync(stored)).toBe(true);
    const { path: rel } = await session.call("create_note", "Ideas QA", "") as { path: string };
    await session.call("write_note", rel, "# Ideas QA\n\nTexto de la nota QA #viajeqa\n");
    const original = readFileSync(join(vault, rel), "utf8");
    await session.checkWith();

    // It asks nothing about data: there is none to remove.
    await storeButton(session.page).click();
    await session.card.getByRole("button", { name: "Desinstalar", exact: true }).click();
    await expect(session.card.getByText("No instalado", { exact: true })).toBeVisible();
    await expect(session.page.getByRole("dialog")).toHaveCount(0);
    expect(existsSync(stored)).toBe(false);
    await session.checkWithout();

    // A note is still edited and saved.
    await session.page.getByRole("tab", { name: "Editar", exact: true }).click();
    await session.page.locator(".cm-content").first().click();
    await session.page.keyboard.press("ControlOrMeta+End");
    await session.page.keyboard.type("Una línea más");
    await session.page.keyboard.press("ControlOrMeta+S");
    await expect.poll(() => readFileSync(join(vault, rel), "utf8")).toContain("Una línea más");
    expect(readFileSync(join(vault, rel), "utf8").startsWith(original.trimEnd())).toBe(true);
    await session.page.getByRole("tab", { name: "Lectura", exact: true }).click();

    // Removing it is remembered.
    await session.app.close();
    session = await launch();
    await session.checkWithout();

    await installIncluded(session.page, "Notas");
    await session.checkWith();

    // The package another version of the app left there is replaced when it opens, without connection.
    const good = readFileSync(stored);
    await session.app.close();
    writeFileSync(stored, "the package of another version");
    session = await launch();
    await session.checkWith();
    expect(readFileSync(stored).equals(good)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await session.app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
