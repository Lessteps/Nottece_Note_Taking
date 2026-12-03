import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));

async function launch(): Promise<ElectronApplication> {
  return electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    cwd: join(HERE, ".."),
    env: sandboxEnv(),
  });
}

/** Opens a secondary window from the main one and returns both pages. */
async function openSecondary(app: ElectronApplication): Promise<{ main: Page; second: Page }> {
  const main = await app.firstWindow();
  await main.waitForSelector("[data-testid], body");
  const next = app.waitForEvent("window");
  await main.evaluate(() => (window as any).nv.invoke("window_open_new", [""]));
  const second = await next;
  await second.waitForLoadState("domcontentloaded");
  return { main, second };
}

/** Replaces shell.openExternal in the main process so the test records links instead of opening a browser. */
async function recordExternalLinks(app: ElectronApplication) {
  await app.evaluate(({ shell }) => {
    (globalThis as any).__opened = [];
    (shell as any).openExternal = async (u: string) => void (globalThis as any).__opened.push(u);
  });
  return () => app.evaluate(() => (globalThis as any).__opened as string[]);
}

test("NV-G-006 una ventana secundaria no abre URLs que no sean http(s)", async () => {
  const app = await launch();
  try {
    const opened = await recordExternalLinks(app);
    const { second } = await openSecondary(app);
    await second.evaluate(() => {
      window.open("file:///etc/passwd");
      window.open("javascript:alert(1)");
      window.open("https://example.com/ok");
    });
    await expect.poll(opened).toEqual(["https://example.com/ok"]);
    expect(app.windows()).toHaveLength(2);
  } finally {
    await app.close();
  }
});

test("NV-G-007 una ventana secundaria no navega fuera de la app", async () => {
  const app = await launch();
  try {
    const opened = await recordExternalLinks(app);
    const { second } = await openSecondary(app);
    const before = second.url();
    await second.evaluate(() => {
      location.href = "https://example.com/away";
    });
    await expect.poll(opened).toEqual(["https://example.com/away"]);
    expect(second.url()).toBe(before);
  } finally {
    await app.close();
  }
});

test("NV-G-008 la ventana secundaria usa el IPC con normalidad", async () => {
  const app = await launch();
  try {
    const { second } = await openSecondary(app);
    const state = await second.evaluate(() => (window as any).nv.invoke("window_state", []));
    expect(typeof (state as { maximized: unknown }).maximized).toBe("boolean");
  } finally {
    await app.close();
  }
});

test("NV-G-009 cerrar desde una ventana cierra esa ventana, no la que tiene el foco", async () => {
  const app = await launch();
  try {
    const { main, second } = await openSecondary(app);
    await second.bringToFront();
    // The call comes from the MAIN window while the secondary one is focused.
    await main.evaluate(() => (window as any).nv.invoke("window_close", []).catch(() => undefined));
    await expect.poll(() => main.isClosed()).toBe(true);
    expect(second.isClosed()).toBe(false);
  } finally {
    await app.close();
  }
});
