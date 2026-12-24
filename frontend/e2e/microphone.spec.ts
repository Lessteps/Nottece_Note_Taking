import { test, expect } from "@playwright/test";
import { _electron as electron, type Page } from "playwright";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Asks for the microphone or the camera like a page does: "ok", or the name of the refusal. */
const ask = (page: Page, what: { audio?: boolean; video?: boolean }) => page.evaluate((w) =>
  navigator.mediaDevices.getUserMedia(w).then((s) => { s.getTracks().forEach((t) => t.stop()); return "ok"; }, (e: Error) => e.name), what);

test("NV-G-010 el panel de Grabaciones graba la voz y la guarda, y nadie más que la app usa el micrófono", async () => {
  const env = sandboxEnv();
  const english = join(env.NV_E2E_HOME, "NoteVault", "Inglés");
  mkdirSync(english, { recursive: true });
  writeFileSync(join(english, "Inglés.resumen.md"), "---\nsubject: english\n---\n# Inglés\n");
  writeFileSync(join(english, "English fixture.md"), "# English fixture\n");
  const app = await electron.launch({
    // A pretend microphone and camera. The permission is still the one the app gives.
    args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--use-fake-device-for-media-stream"],
    cwd: join(HERE, ".."),
    env,
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Notas", exact: true }).click();
    await page.getByRole("button", { name: "Expandir Inglés", exact: true }).click();
    await page.getByRole("treeitem", { name: "English fixture", exact: true }).click();
    await page.getByRole("button", { name: "Grabaciones", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Grabaciones" });
    await panel.getByRole("button", { name: "Grabar mi voz" }).click();
    await expect(panel.getByRole("button", { name: "Parar" })).toBeVisible();
    await page.waitForTimeout(1200);
    await panel.getByRole("button", { name: "Parar" }).click();
    await panel.getByRole("textbox", { name: "Nombre de la grabación" }).fill("Prueba");
    await panel.getByRole("button", { name: "Guardar" }).click();
    const folder = join(english, "Fuentes", "Grabaciones");
    const saved = () => { try { return readdirSync(folder).filter((f) => f.endsWith(" Prueba.webm")); } catch { return []; } };
    await expect.poll(() => saved().length).toBe(1);
    expect(statSync(join(folder, saved()[0]!)).size).toBeGreaterThan(500);

    // The camera of the receipt scanner goes on working. Both at once is something the app never asks for.
    expect(await ask(page, { video: true })).toBe("ok");
    expect(await ask(page, { audio: true, video: true })).toBe("NotAllowedError");

    // A frame inside the window, even one of the same origin and with the permission delegated, gets nothing.
    const inFrame = await page.evaluate(async () => {
      const frame = document.createElement("iframe");
      frame.allow = "microphone; camera";
      frame.srcdoc = "<p>frame</p>";
      const loaded = new Promise((ok) => { frame.onload = ok; });
      document.body.append(frame);
      await loaded;
      const media = frame.contentWindow!.navigator.mediaDevices;
      const said = [];
      for (const what of [{ audio: true }, { video: true }]) said.push(await media.getUserMedia(what).then(() => "ok", (e: Error) => e.name));
      frame.remove();
      return said;
    });
    expect(inFrame).toEqual(["NotAllowedError", "NotAllowedError"]);

    const next = app.waitForEvent("window");
    await page.evaluate(() => (window as unknown as { nv: { invoke(m: string, a: unknown[]): Promise<unknown> } }).nv.invoke("window_open_new", [""]));
    const second = await next;
    await second.waitForLoadState("domcontentloaded");
    // It has the chat too, where the voice dictation uses the microphone.
    expect(await ask(second, { audio: true })).toBe("ok");
    expect(await ask(second, { video: true })).toBe("NotAllowedError");
  } finally {
    await app.close();
  }
});
