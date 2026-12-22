import { test, expect, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { sandboxEnv } from "./helpers";

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRATCH = resolve(tmpdir());
const TITLE = "Lifecycle fixture";
const REL = `${TITLE}.md`;
const INITIAL = "# Lifecycle fixture\n\nOriginal isolated body.\n";

type ObservedWindow = Window & {
  nv: {
    invoke: (method: string, args: unknown[]) => Promise<unknown>;
    onWatchEvent: (cb: (event: unknown) => void) => () => void;
  };
  lifecycleEvents?: unknown[];
};

let app: ElectronApplication | undefined;
let win: Page | undefined;
let env: ReturnType<typeof sandboxEnv>;
let home: string;
let vaultA: string;
let vaultB: string;
let stderr: string;

async function invoke(page: Page, method: string, args: unknown[] = []) {
  return page.evaluate(({ method, args }) =>
    (window as unknown as ObservedWindow).nv.invoke(method, args), { method, args });
}

async function observe(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as ObservedWindow;
    w.lifecycleEvents = [];
    w.nv.onWatchEvent((event) => w.lifecycleEvents!.push(event));
  });
}

async function launch() {
  app = await electron.launch({
    cwd: FRONTEND,
    args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", `--user-data-dir=${join(home, "chromium")}`],
    env,
  });
  app.process().stderr?.on("data", (chunk) => { stderr += String(chunk); });
  win = await app.firstWindow();
  // A tiling window manager may otherwise squeeze the editor behind the side panels.
  await win.setViewportSize({ width: 1600, height: 1000 });
  await expect(win.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Notas", exact: true })).toBeVisible({ timeout: 30_000 });
  await win.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Notas", exact: true }).click();
  await observe(win);
  const paths = await app.evaluate(({ app }) => ({ userData: app.getPath("userData"), home: app.getPath("home") }));
  expect(paths.userData.startsWith(home + sep)).toBe(true);
  const runtime = { fixtureHome: home, paths, runtime: await app.evaluate(() => process.versions) };
  const runtimePath = test.info().outputPath(`isolated-runtime-${app.process().pid}.json`);
  writeFileSync(runtimePath, JSON.stringify(runtime, null, 2));
  await test.info().attach("isolated-runtime", { path: runtimePath, contentType: "application/json" });
  return win;
}

async function openFixture(page: Page) {
  await page.getByRole("treeitem", { name: TITLE, exact: true }).click();
  await page.getByRole("tab", { name: "Editar", exact: true }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("Original isolated body.");
}

async function appendInEditor(page: Page, text: string) {
  await page.locator(".cm-content").click();
  // Replace through user input with a known complete document. Ctrl+End is platform-dependent
  // around CodeMirror's trailing empty line, so do not infer saved bytes from caret placement.
  await page.keyboard.press("Control+A");
  await page.keyboard.insertText(INITIAL + "\n" + text);
  await expect(page.locator(".cm-content")).toContainText(text);
}

test.beforeEach(async () => {
  env = sandboxEnv();
  home = env.NV_E2E_HOME;
  // sandboxEnv uses the temporary directory (TMPDIR when configured), never a real vault.
  expect(resolve(home).startsWith(SCRATCH + sep)).toBe(true);
  vaultA = join(home, "NoteVault");
  vaultB = join(home, "Lifecycle second vault");
  for (const vault of [vaultA, vaultB]) {
    mkdirSync(vault, { recursive: true });
    writeFileSync(join(vault, REL), INITIAL, "utf-8");
  }
  mkdirSync(join(home, ".notevault"), { recursive: true });
  // Seed legitimate recent-vault settings before boot, not a bypass of vault_open validation.
  writeFileSync(join(home, ".notevault", "settings.json"), JSON.stringify({
    active_vault: vaultA,
    recent_vaults: [vaultA, vaultB],
  }), "utf-8");
  stderr = "";
  await launch();
});

// Playwright requires a destructured first argument, even with no fixtures.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, info) => {
  const errors: unknown[] = [];
  try {
    if (info.status !== info.expectedStatus && app) {
      for (const [index, page] of app.windows().entries()) {
        if (page.isClosed()) continue;
        await info.attach(`window-${index}-dom`, { body: await page.locator("body").innerText(), contentType: "text/plain" });
        await info.attach(`window-${index}-watch-events`, {
          body: JSON.stringify(await page.evaluate(() => (window as unknown as ObservedWindow).lifecycleEvents ?? []), null, 2),
          contentType: "application/json",
        });
        const screenshotPath = info.outputPath(`window-${index}.png`);
        await page.screenshot({ path: screenshotPath });
        await info.attach(`window-${index}-screenshot`, { path: screenshotPath, contentType: "image/png" });
        writeFileSync(info.outputPath(`window-${index}-dom.txt`), await page.locator("body").innerText());
        writeFileSync(info.outputPath(`window-${index}-watch-events.json`), JSON.stringify(await page.evaluate(() => (window as unknown as ObservedWindow).lifecycleEvents ?? []), null, 2));
      }
      await info.attach("electron-stderr", { body: stderr, contentType: "text/plain" });
      const disksPath = info.outputPath("fixture-disks.json");
      writeFileSync(disksPath, JSON.stringify({ a: readFileSync(join(vaultA, REL), "utf-8"), b: readFileSync(join(vaultB, REL), "utf-8") }, null, 2));
      await info.attach("fixture-disks", { path: disksPath, contentType: "application/json" });
    }
  } catch (error) {
    errors.push(error);
  } finally {
    try {
      await app?.close();
    } catch (error) {
      errors.push(error);
    } finally {
      app = undefined;
      win = undefined;
      try {
        rmSync(home, { recursive: true, force: true });
      } catch (error) {
        errors.push(error);
      }
    }
  }
  if (errors.length) throw new AggregateError(errors, "Lifecycle fixture teardown failed");
});

test("NV-L-001 autosave without Ctrl+S persists after a real Electron restart", async () => {
  await openFixture(win!);
  const body = "Autosaved without any explicit save command.";
  await appendInEditor(win!, body);
  // Must reach disk BEFORE close: a shutdown flush cannot make this assertion pass.
  await expect.poll(() => readFileSync(join(vaultA, REL), "utf-8"), { timeout: 15_000 }).toBe(INITIAL + "\n" + body);
  await expect(win!.getByText("Guardado", { exact: true }).first()).toBeVisible();
  await app!.close();
  app = undefined;
  const restarted = await launch();
  // Reopen through the real quick switcher, regardless of whether tabs are restored automatically.
  await restarted.keyboard.press("Control+P");
  await restarted.getByPlaceholder(/Busca una nota por nombre/).fill(TITLE);
  await expect(restarted.getByText(TITLE, { exact: true }).last()).toBeVisible();
  await restarted.keyboard.press("Enter");
  await restarted.getByRole("tab", { name: "Editar", exact: true }).click();
  await expect(restarted.locator(".cm-content")).toContainText(body);
  expect(readFileSync(join(vaultA, REL), "utf-8")).toBe(INITIAL + "\n" + body);
});

test("NV-L-002 external note edits and new files appear through the watcher without refresh", async () => {
  await openFixture(win!);
  const changed = "# Lifecycle fixture\n\nExternal replacement from another editor.\n";
  writeFileSync(join(vaultA, REL), changed, "utf-8");
  writeFileSync(join(vaultA, "Watcher created.md"), "# Watcher created\n", "utf-8");
  await expect(win!.locator(".cm-content")).toContainText("External replacement from another editor.", { timeout: 15_000 });
  await expect(win!.locator(".cm-content")).not.toContainText("Original isolated body.");
  await expect(win!.getByRole("treeitem", { name: "Watcher created", exact: true })).toBeVisible({ timeout: 15_000 });
  expect(readFileSync(join(vaultA, REL), "utf-8")).toBe(changed);
});

test("NV-L-003 switching vault reattaches the watcher to the new vault", async () => {
  await openFixture(win!);
  // Same public IPC as VaultDialog.choose, with its documented renderer reload boundary.
  expect(await invoke(win!, "vault_open", [vaultB])).toEqual({ ok: true, name: "Lifecycle second vault", path: vaultB });
  await win!.reload();
  await win!.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Notas", exact: true }).click();
  await observe(win!);
  await openFixture(win!);
  const changed = "# Lifecycle fixture\n\nExternal update in the SECOND vault.\n";
  writeFileSync(join(vaultB, REL), changed, "utf-8");
  writeFileSync(join(vaultB, "New vault watched.md"), "# New vault watched\n", "utf-8");
  await expect(win!.locator(".cm-content")).toContainText("External update in the SECOND vault.", { timeout: 15_000 });
  await expect(win!.getByRole("treeitem", { name: "New vault watched", exact: true })).toBeVisible({ timeout: 15_000 });
  expect(readFileSync(join(vaultA, REL), "utf-8")).toBe(INITIAL);
  expect(readFileSync(join(vaultB, REL), "utf-8")).toBe(changed);
});

test("NV-L-004 a secondary Electron window opens and autosaves the requested note", async () => {
  await openFixture(win!);
  const opened = app!.waitForEvent("window");
  expect(await invoke(win!, "window_open_new", [REL])).toEqual({ ok: true });
  const secondary = await opened;
  await secondary.setViewportSize({ width: 1600, height: 1000 });
  await expect(secondary.getByRole("tab", { name: "Editar", exact: true })).toBeVisible({ timeout: 15_000 });
  await secondary.getByRole("tab", { name: "Editar", exact: true }).click();
  await expect(secondary.locator(".cm-content")).toContainText("Original isolated body.");
  await observe(secondary);
  const body = "Autosaved from the secondary Electron window.";
  await appendInEditor(secondary, body);
  await expect.poll(() => readFileSync(join(vaultA, REL), "utf-8"), { timeout: 15_000 }).toBe(INITIAL + "\n" + body);
  await expect(secondary.getByText("Guardado", { exact: true }).first()).toBeVisible();
  await expect(win!.locator(".cm-content")).toContainText(body, { timeout: 15_000 });
});

test("NV-L-005 a secondary window receives external watcher updates without refresh", async () => {
  const opened = app!.waitForEvent("window");
  expect(await invoke(win!, "window_open_new", [REL])).toEqual({ ok: true });
  const secondary = await opened;
  await secondary.setViewportSize({ width: 1600, height: 1000 });
  await secondary.getByRole("tab", { name: "Editar", exact: true }).click();
  await expect(secondary.locator(".cm-content")).toContainText("Original isolated body.");
  await observe(secondary);
  writeFileSync(join(vaultA, REL), "# Lifecycle fixture\n\nExternal edit for both windows.\n", "utf-8");
  await expect(secondary.locator(".cm-content")).toContainText("External edit for both windows.", { timeout: 15_000 });
});

/** Replaces the native dialog: it records each question and answers with the given button. */
async function answerCloseDialog(response: number) {
  await app!.evaluate(({ dialog }, answer) => {
    const g = globalThis as unknown as { closeQuestions?: number };
    g.closeQuestions = 0;
    dialog.showMessageBox = (async () => {
      g.closeQuestions! += 1;
      return { response: answer, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  }, response);
}
const closeQuestions = () => app!.evaluate(() => (globalThis as unknown as { closeQuestions?: number }).closeQuestions ?? 0);

test("NV-L-010 Ctrl+R right after typing saves the note before relaunching", async () => {
  await openFixture(win!);
  // Only the exit matters here: a real relaunch would leave a second app running.
  await app!.evaluate(({ app }) => { app.relaunch = () => undefined; });
  const exited = new Promise((done) => app!.process().once("exit", done));
  const body = "Typed right before Ctrl+R.";
  await appendInEditor(win!, body);
  await app!.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0]!.webContents;
    setTimeout(() => wc.sendInputEvent({ type: "keyDown", keyCode: "R", modifiers: ["control"] }), 0);
  });
  await exited;
  app = undefined;
  expect(readFileSync(join(vaultA, REL), "utf-8")).toBe(INITIAL + "\n" + body);
});

test("NV-L-011 closing with a conflicted note asks, and cancelling keeps the text", async () => {
  await openFixture(win!);
  const external = "# Lifecycle fixture\n\nChanged by another program.\n";
  const body = "Mine, not saved yet.";
  await appendInEditor(win!, body);
  writeFileSync(join(vaultA, REL), external, "utf-8");
  await answerCloseDialog(0);
  await invoke(win!, "window_close");
  await expect.poll(closeQuestions).toBe(1);
  await expect(win!.locator(".cm-content")).toContainText(body);
  expect(readFileSync(join(vaultA, REL), "utf-8")).toBe(external);

  // Quitting the whole app asks as well; accepting closes it and leaves the disk version alone.
  await answerCloseDialog(1);
  const exited = new Promise((done) => app!.process().once("exit", done));
  await app!.evaluate(({ app }) => { setTimeout(() => app.quit(), 0); });
  await exited;
  app = undefined;
  expect(readFileSync(join(vaultA, REL), "utf-8")).toBe(external);
});

test("NV-L-012 a vault switch asks about a conflicted secondary window, then closes it", async () => {
  await openFixture(win!);
  const opened = app!.waitForEvent("window");
  await invoke(win!, "window_open_new", [REL]);
  const secondary = await opened;
  await secondary.setViewportSize({ width: 1600, height: 1000 });
  await secondary.getByRole("tab", { name: "Editar", exact: true }).click();
  await appendInEditor(secondary, "Only in the secondary window.");
  const external = "# Lifecycle fixture\n\nChanged by another program.\n";
  writeFileSync(join(vaultA, REL), external, "utf-8");

  await answerCloseDialog(0);
  await expect(invoke(win!, "vault_open", [vaultB])).rejects.toThrow(/cancelado/);
  expect(await closeQuestions()).toBe(1);
  await expect(secondary.locator(".cm-content")).toContainText("Only in the secondary window.");

  await answerCloseDialog(1);
  const closed = secondary.waitForEvent("close");
  expect(await invoke(win!, "vault_open", [vaultB])).toMatchObject({ ok: true });
  await closed;
  expect(readFileSync(join(vaultA, REL), "utf-8")).toBe(external);
  expect(readFileSync(join(vaultB, REL), "utf-8")).toBe(INITIAL);
});

test("NV-L-013 text discarded on a vault switch is not written into the new vault", async () => {
  await openFixture(win!);
  rmSync(join(vaultB, REL));
  await appendInEditor(win!, "Discarded on purpose.");
  writeFileSync(join(vaultA, REL), "# Lifecycle fixture\n\nChanged by another program.\n", "utf-8");
  await win!.locator('[data-testid="vault-switch"], button[title*="vault" i]').first().click();
  await win!.getByRole("dialog", { name: "Elige tu vault" }).getByText("Lifecycle second vault", { exact: true }).click();
  await win!.getByRole("button", { name: "Cambiar sin guardar", exact: true }).click();
  await expect.poll(async () => ((await invoke(win!, "app_info").catch(() => null)) as { vault_path?: string } | null)?.vault_path, { timeout: 15_000 }).toBe(vaultB);
  await win!.waitForTimeout(2500);
  expect(existsSync(join(vaultB, REL))).toBe(false);
});

test("NV-L-014 a frozen main window does not block a vault switch from a secondary one", async () => {
  await openFixture(win!);
  const opened = app!.waitForEvent("window");
  await invoke(win!, "window_open_new", [REL]);
  const secondary = await opened;
  await expect(secondary.getByRole("tab", { name: "Editar", exact: true })).toBeVisible({ timeout: 15_000 });
  await answerCloseDialog(1);
  await win!.evaluate(() => { setTimeout(() => { for (;;) { /* frozen */ } }, 0); });
  const switched = await Promise.race([
    invoke(secondary, "vault_open", [vaultB]),
    new Promise((done) => setTimeout(() => done("blocked"), 9_000)),
  ]);
  expect(switched).toMatchObject({ ok: true });
  expect(await closeQuestions()).toBe(1);
  // The frozen window comes back on the new vault.
  await expect.poll(() => app!.evaluate(async ({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes("note="))!;
    const answer = main.webContents.executeJavaScript("window.nv.invoke('app_info', []).then((i) => i.vault_path)").catch(() => "reloading");
    return await Promise.race([answer, new Promise((done) => setTimeout(() => done("frozen"), 1000))]);
  }), { timeout: 20_000 }).toBe(vaultB);
});
