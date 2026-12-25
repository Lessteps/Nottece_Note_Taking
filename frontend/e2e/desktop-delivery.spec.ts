import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installOfficial, sandboxEnv } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("los módulos instalados llegan al escritorio: avisos, selector de archivos y enlaces", async () => {
  test.setTimeout(90_000);
  const env = sandboxEnv();
  const app = await electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  try {
    const page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await rail.getByRole("button", { name: "Vista General", exact: true }).waitFor();
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });

    const folder = join(env.NV_E2E_HOME, "Carpeta QA");
    const photo = join(env.NV_E2E_HOME, "foto.png");
    mkdirSync(folder);
    writeFileSync(photo, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
    /** What the system would show is written down instead. */
    await app.evaluate(({ Notification, dialog, shell }, photo) => {
      const seen = { notes: [] as Electron.Notification[], links: [] as string[] };
      (globalThis as unknown as { seen: typeof seen }).seen = seen;
      Notification.isSupported = () => true; // A Linux without libnotify, like the one of the CI, says no.
      Notification.prototype.show = function (this: Electron.Notification) { seen.notes.push(this); };
      dialog.showOpenDialogSync = (() => [photo]) as typeof dialog.showOpenDialogSync;
      shell.trashItem = async () => { throw new Error("no trash"); };
      shell.openExternal = async (url) => { seen.links.push(url); };
    }, photo);
    const notes = () => app.evaluate(() => (globalThis as unknown as { seen: { notes: Electron.Notification[] } }).seen.notes.map((n) => n.body));

    // A reminder whose time has come: once, and it takes to Tasks.
    await call("tasks_create", { name: "Llamar QA", reminder: "2026-01-02T09:00" });
    await call("tasks_create", { name: "Hecha QA", reminder: "2026-01-02T09:00", status: "Completado" });
    await page.reload(); // it looks a few seconds after opening, and then every minute
    await expect.poll(notes, { timeout: 20_000 }).toEqual(["Llamar QA"]);
    const inTasks = page.getByRole("button", { name: /Avisos programados|Recordatorios/ }).filter({ visible: true }).first();
    await rail.getByRole("button", { name: "Notas", exact: true }).click();
    await expect(inTasks).toHaveCount(0);
    await app.evaluate(() => { (globalThis as unknown as { seen: { notes: Electron.Notification[] } }).seen.notes[0]!.emit("click"); });
    await expect(inTasks).toBeVisible();
    expect(await call("tasks_due_reminders")).toEqual([]);

    await installOfficial(app, page, "Proyectos", "projects");
    await app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog; }, folder);
    expect(await call("projects_pick_folder")).toEqual({ path: folder });

    // The trash of the system may refuse a file: then it goes to the one of the vault.
    writeFileSync(join(folder, "borrador.txt"), "QA");
    const project = await call("projects_create", { name: "Proyecto QA" }) as { id: string };
    const linked = await call("projects_folder_link", project.id, folder) as { folder: { id: string } };
    await call("projects_file_delete", project.id, linked.folder.id, "borrador.txt");
    const bin = join(env.NV_E2E_HOME, "NoteVault", ".notevault", ".papelera", "vinculadas");
    await expect.poll(() => existsSync(bin) && readdirSync(bin)).toEqual([expect.stringMatching(/borrador\.txt$/)]);
    expect(readdirSync(folder)).toEqual([]);

    await installOfficial(app, page, "Ejercicio", "exercise");
    expect(await call("ex_photo_pick", "2026-01-02")).toMatchObject({ ok: true });

    await installOfficial(app, page, "Navegador Web", "web");
    await call("web_open", "https://example.com/qa");
    expect(await app.evaluate(() => (globalThis as unknown as { seen: { links: string[] } }).seen.links)).toEqual(["https://example.com/qa"]);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
