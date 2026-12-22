import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addSource } from "../src/core/english/sources";
import { sandboxEnv } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Reproductor se quita sin perder la biblioteca ni interrumpir el repaso", async () => {
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  mkdirSync(vault, { recursive: true });
  const wav = Buffer.alloc(44 + 8_000 * 2 * 60);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24); wav.writeUInt32LE(16_000, 28); wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
  const media = join(vault, "Podcast QA.wav");
  const transcript = join(vault, "Podcast QA.srt");
  writeFileSync(media, wav);
  writeFileSync(transcript, "1\n00:00:01,000 --> 00:00:09,000\nTesting the player.\n");
  const source = addSource(vault, { title: "Podcast QA", kind: "podcast", media, transcript });
  const english = join(vault, "Inglés");
  const recordings = join(english, "Fuentes", "Grabaciones");
  mkdirSync(recordings, { recursive: true });
  writeFileSync(join(english, "Inglés.resumen.md"), "---\nsubject: english\n---\n# Inglés\n");
  writeFileSync(join(english, "English fixture.md"), "# English fixture\n");
  const recording = join(recordings, "Grabación QA.wav");
  writeFileSync(recording, wav);
  const files = [media, transcript, recording, join(vault, ".notevault", "estudio", "fuentes", `${source.id}.json`)];
  const original = files.map((file) => readFileSync(file));
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"], env });
  try {
    const page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    const palette = page.getByRole("dialog", { name: "Paleta de comandos" });
    const player = () => palette.getByRole("button", { name: /Reproductor de inglés/ });
    const searchPlayer = async () => {
      await page.keyboard.press("ControlOrMeta+Shift+P");
      await palette.getByRole("textbox").fill("Reproductor de inglés");
    };
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    await expect(call("en_source_list")).rejects.toThrow(/método/i);
    await expect(call("en_vocab_add", "example", "ejemplo", "B1", "2027-01-01")).resolves.toMatchObject({ ok: true });
    await rail.getByRole("button", { name: "Notas", exact: true }).click();
    await page.getByRole("button", { name: "Expandir Inglés", exact: true }).click();
    await page.getByRole("treeitem", { name: "English fixture", exact: true }).click();
    const sources = page.getByRole("button", { name: "Reproductor", exact: true });
    const recordingsLauncher = page.getByRole("button", { name: "Grabaciones", exact: true });
    await expect(sources).toHaveCount(0);
    await expect(recordingsLauncher).toHaveCount(0);
    await searchPlayer();
    await expect(player()).toHaveCount(0);
    await page.keyboard.press("Escape");
    const manifest = JSON.parse(readFileSync(join(delivery!, "dist-electron", "player-catalog.json"), "utf8"));
    const card = () => page.getByRole("article", { name: "Reproductor de inglés", exact: true });
    const manage = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    const close = async () => {
      await rail.getByRole("button", { name: "Notas", exact: true }).click();
      await page.getByRole("treeitem", { name: "English fixture", exact: true }).click();
    };
    const install = async () => {
      await manage();
      await expect(card().getByText("No instalado", { exact: true })).toBeVisible();
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
      }, join(delivery!, "modules", manifest.assetName));
      await card().getByRole("button", { name: "Importar archivo oficial" }).click();
      await expect(card().getByText("Activo", { exact: true })).toBeVisible();
      await close();
    };
    await install();
    await expect(sources).toBeVisible();
    await expect(recordingsLauncher).toBeVisible();
    await searchPlayer();
    await player().click();
    const openMedia = page.getByRole("button", { name: /Abrir video o audio/ });
    await expect(openMedia).toBeVisible();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialogSync = (() => [file]) as typeof dialog.showOpenDialogSync;
    }, media);
    await openMedia.click();
    await expect(page.getByText("Podcast QA.wav", { exact: true })).toBeVisible();
    await rail.getByRole("button", { name: "Notas", exact: true }).click();
    await page.getByRole("treeitem", { name: "English fixture", exact: true }).click();
    await sources.click();
    await expect(page.getByText("Podcast QA", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Abrir", exact: true }).click();
    const mini = page.getByRole("region", { name: "Micro reproductor" });
    const audio = mini.locator("audio");
    await expect(mini).toBeVisible();
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0);
    const url = await audio.getAttribute("src");
    await manage();
    await card().getByRole("button", { name: "Desinstalar" }).click();
    await expect(card().getByText("No instalado", { exact: true })).toBeVisible();
    await close();
    await expect(mini).toHaveCount(0);
    await expect(sources).toHaveCount(0);
    await expect(recordingsLauncher).toHaveCount(0);
    await expect(call("en_source_open", source.id)).rejects.toThrow(/método/i);
    await expect(fetch(url!)).rejects.toThrow();
    files.forEach((file, i) => expect(readFileSync(file).equals(original[i]!)).toBe(true));
    await install();
    await expect(call("en_source_list")).resolves.toMatchObject({ items: [expect.objectContaining({ id: source.id, title: source.title })] });
    await expect(mini).toHaveCount(0);
    await expect(sources).toBeVisible();
    await sources.click();
    await page.getByRole("button", { name: "Abrir", exact: true }).click();
    await expect(mini).toBeVisible();
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
