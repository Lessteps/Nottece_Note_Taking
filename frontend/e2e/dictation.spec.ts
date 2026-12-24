import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { existsSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * The real engine and voice model are 670 MB, so CI does not run the tests that listen. To run them:
 *   NV_DICTATION_VOICES  a folder with es.wav and en.wav: someone saying the sentences below.
 *   NV_DICTATION_FILES   a folder with the files of the add-on already installed, or "download" to install them from the store.
 */
const VOICES = process.env.NV_DICTATION_VOICES;
const FILES = process.env.NV_DICTATION_FILES;
const VERSION = "parakeet-v3-sherpa-2.0.4";

const launch = (env: Record<string, string>, voice?: string) => electron.launch({
  args: [process.env.NV_EXERCISE_DELIVERY_DIR ?? ".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--use-fake-device-for-media-stream", ...(voice ? [`--use-file-for-fake-audio-capture=${voice}`] : [])],
  cwd: join(HERE, ".."),
  env,
});
const store = async (page: Page) => {
  await page.getByRole("button", { name: "Tienda", exact: true }).first().click();
  return page.getByRole("region", { name: "Complementos" }).getByRole("article", { name: "Dictado por voz" });
};
const openChat = (page: Page) => page.getByRole("button", { name: "Asistente IA", exact: true }).first().click();
const voiceButton = (page: Page) => page.getByRole("button", { name: "Dictar por voz" });

test("NV-V-001 sin el complemento ningún chat ofrece la voz, y la Tienda lo ofrece en Complementos", async () => {
  const app = await launch(sandboxEnv());
  try {
    const page = await app.firstWindow();
    await openChat(page);
    await expect(page.getByRole("textbox", { name: "Pregunta al asistente" })).toBeVisible();
    await expect(voiceButton(page)).toHaveCount(0);
    const card = await store(page);
    await expect(card.getByRole("status")).toHaveText("No instalado");
    await expect(card.getByRole("button", { name: "Instalar" })).toBeEnabled();
    await expect(card.getByRole("button", { name: /Importar|Abrir/ })).toHaveCount(0);
  } finally {
    await app.close();
  }
});

for (const [language, words] of [["es", /viajeros.*informen/i], ["en", /communication channels/i]] as const) {
  test(`NV-V-002 (${language}) instalado, el botón aparece, escribe lo que se dijo y se va al desinstalarlo`, async () => {
    test.skip(!VOICES || !FILES, "Necesita el motor y las voces: mira el comienzo de este archivo.");
    test.setTimeout(30 * 60_000);
    const env = sandboxEnv();
    const root = join(env.NV_E2E_HOME!, ".notevault", "dictation");
    if (FILES !== "download") {
      mkdirSync(root, { recursive: true });
      symlinkSync(FILES!, join(root, VERSION), "junction");
    }
    const app: ElectronApplication = await launch(env, join(VOICES!, `${language}.wav`));
    try {
      const page = await app.firstWindow();
      await openChat(page);
      const box = page.getByRole("textbox", { name: "Pregunta al asistente" });
      await expect(box).toBeVisible();
      if (FILES === "download") {
        await expect(voiceButton(page)).toHaveCount(0);
        const card = await store(page);
        await card.getByRole("button", { name: "Instalar" }).click();
        await expect(card.getByRole("progressbar")).toBeVisible();
        await expect(card.getByRole("button", { name: "Desinstalar" })).toBeVisible({ timeout: 25 * 60_000 });
        expect(readdirSync(root)).toEqual([VERSION]);
      }
      // The chats of the modules have it too.
      const modules = page.getByRole("navigation", { name: "Módulos", exact: true });
      if (!process.env.NV_EXERCISE_DELIVERY_DIR) for (const [name, chat] of [["Finanzas", /^Pregunta al /], ["Mentor", "Mensaje para el Mentor"]] as const) {
        await modules.getByRole("button", { name, exact: true }).click();
        await expect(page.getByRole("textbox", { name: chat })).toBeVisible();
        await expect(voiceButton(page)).toHaveCount(1);
      }
      await modules.getByRole("button", { name: "Notas", exact: true }).click();
      await voiceButton(page).click();
      const end = page.getByRole("button", { name: "Terminar de dictar" });
      await expect(end).toBeVisible();
      await page.waitForTimeout(12_000);
      await end.click();
      await expect(box).toHaveValue(words, { timeout: 90_000 });
      console.log(language, await box.inputValue());
      await expect(box).toBeFocused();

      await (await store(page)).getByRole("button", { name: "Desinstalar" }).click();
      await expect(voiceButton(page)).toHaveCount(0);
      await expect.poll(() => existsSync(root)).toBe(false);
      if (FILES !== "download") expect(readdirSync(FILES!)).toContain("tokens.txt"); // only the link was removed
    } finally {
      await app.close();
    }
  });
}
