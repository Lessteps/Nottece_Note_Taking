import { expect, test, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

// Browses for real, on pages of a local server: what a visit leaves in the bookmarks, the history and the time per site.

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGES: Record<string, string> = {
  "/uno": `<title>Primera página</title><h1>Primera</h1><a href="/dos">Ir a la segunda</a>`,
  "/dos": `<title>Segunda página</title><h1>Segunda</h1>`,
  // Like YouTube: it changes the address without loading another document.
  "/videos": `<title>Videos</title><h1>Videos</h1><button onclick="history.pushState({},'','/videos/shorts');document.title='Cortos'">Cortos</button>`,
};

let app: ElectronApplication;
let win: Page;
let server: Server;
let base = "";
let web = "";

const tab = (name: string) => win.getByRole("tab", { name, exact: true });
const address = () => win.getByPlaceholder(/^Buscar o ingresar URL/);
/** Runs code in the page of the browser. */
const inPage = <T>(code: string): Promise<T> =>
  app.evaluate(({ webContents }, js) => webContents.getAllWebContents().find((w) => w.getType() === "webview")!.executeJavaScript(js, true), code) as Promise<T>;
const pageText = () => inPage<string>("document.body.innerText").catch(() => "");
const day = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); };
/** Today's file of the history or of the time per site. */
function today(folder: "historial" | "uso"): string | undefined {
  const root = join(web, folder);
  return existsSync(root) ? (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith(`${day()}.json`)).map((f) => join(root, f))[0] : undefined;
}
const visits = () => { const file = today("historial"); return file ? (JSON.parse(readFileSync(file, "utf8")) as Array<{ url: string; title: string }>).map(({ url, title }) => [url.replace(base, ""), title]) : []; };

async function go(path: string, text: string) {
  await tab("Navegador").click();
  await expect.poll(pageText).not.toBe(""); // opened again, it starts on its last page
  await address().fill(base + path);
  await address().press("Enter");
  await expect.poll(pageText).toContain(text);
}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const html = PAGES[req.url ?? ""];
    res.writeHead(html ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    res.end(html ? `<!doctype html>${html}` : "");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const env = sandboxEnv();
  web = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "web");
  app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env });
  win = await app.firstWindow();
  await win.locator("aside[aria-label='Acceso panel lateral']").getByRole("button", { name: "Navegador Web" }).click({ timeout: 30_000 });
  await win.evaluate((url) => {
    localStorage.setItem("nv.webPages", JSON.stringify({ pages: [{ id: "p1", url, title: "" }], activeId: "p1" }));
  }, `${base}/uno`);
  await win.reload();
  await expect(address()).toBeVisible({ timeout: 30_000 });
  await expect.poll(pageText, { timeout: 15_000 }).toContain("Primera");
});

test.afterAll(async () => {
  await app?.close();
  server?.close();
});

test("NV-W-010 the star of the open page is a bookmark that opens it again", async () => {
  await win.getByRole("button", { name: "Guardar en marcadores" }).click();
  await expect(win.getByRole("button", { name: "Quitar de marcadores" })).toBeVisible();
  await go("/dos", "Segunda");
  await expect(win.getByRole("button", { name: "Guardar en marcadores" })).toBeVisible();

  await tab("Marcadores").click();
  await win.getByRole("button", { name: /Primera página/ }).click();
  await expect.poll(pageText).toContain("Primera");
  await win.getByRole("button", { name: "Quitar de marcadores" }).click();
  await tab("Marcadores").click();
  await expect(win.getByText("Aún no hay marcadores.")).toBeVisible();
});

test("NV-W-011 the history has each visit with its own title", async () => {
  await tab("Historial").click();
  await win.getByRole("button", { name: "Borrar historial" }).click();
  await win.getByRole("alertdialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(win.getByText("Sin visitas ese día.")).toBeVisible();

  await go("/uno", "Primera");
  await inPage("document.querySelector('a').click()");
  await expect.poll(pageText).toContain("Segunda");
  await go("/videos", "Videos");
  await inPage("document.querySelector('button').click()");
  await expect.poll(visits).toEqual([["/uno", "Primera página"], ["/dos", "Segunda página"], ["/videos", "Videos"], ["/videos/shorts", "Cortos"]]);

  await tab("Historial").click();
  await win.getByRole("button", { name: /Segunda página/ }).click();
  await expect.poll(pageText).toContain("Segunda");
});

test("NV-W-012 a blocked part of a site is blocked also when the page moves by itself", async () => {
  await tab("Restricciones").click();
  await win.getByPlaceholder("youtube.com/shorts").fill("/videos/shorts");
  await win.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(win.getByText("Reglas guardadas.").last()).toBeVisible();
  await go("/videos", "Videos");
  await inPage("document.querySelector('button').click()").catch(() => undefined);
  await expect.poll(pageText).toContain("Página bloqueada");
});

test("NV-W-015 going back from the notice leaves the page that was closed behind", async () => {
  const rules = JSON.parse(readFileSync(join(web, "restricciones.json"), "utf8")) as object;
  await go("/uno", "Primera");
  await go("/dos", "Segunda");
  // The rules change with the page open, as when its time runs out.
  writeFileSync(join(web, "restricciones.json"), JSON.stringify({ ...rules, blocked_patterns: ["/dos"] }));
  await expect.poll(pageText).toContain("Página bloqueada");
  await win.getByRole("button", { name: "Atrás" }).click();
  await expect.poll(pageText).toContain("Primera");
  writeFileSync(join(web, "restricciones.json"), JSON.stringify(rules));
});

test("NV-W-013 the time counts only while the page is on screen, and shows at once", async () => {
  await go("/uno", "Primera");
  const seconds = () => win.evaluate(async () => {
    const { usage } = (await (window as unknown as { nv: { invoke(m: string, a: unknown[]): Promise<unknown> } }).nv.invoke("web_overview", [])) as { usage: Array<{ host: string; seconds: number }> };
    return usage.find((u) => u.host === "127.0.0.1")?.seconds ?? 0;
  });
  const before = await seconds();
  await expect.poll(seconds, { timeout: 8000 }).toBeGreaterThan(before + 2);

  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]!.isMinimized = () => true; });
  await win.waitForTimeout(1200);
  const hidden = await seconds();
  await win.waitForTimeout(3000);
  expect(await seconds()).toBe(hidden);
  await app.evaluate(({ BrowserWindow }) => { delete (BrowserWindow.getAllWindows()[0] as { isMinimized?: unknown }).isMinimized; });
});

test("NV-W-014 the daily limit closes the page that is open when it is reached", async () => {
  await tab("Restricciones").click();
  await win.getByPlaceholder("youtube.com 30").fill("127.0.0.1 1");
  await win.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(win.getByText("Reglas guardadas.").last()).toBeVisible();
  await go("/uno", "Primera");
  test.setTimeout(120_000);
  // Nobody touches it: the time runs out by itself.
  await expect.poll(pageText, { timeout: 70_000, intervals: [1000] }).toContain("Llegaste al límite diario de 1 min");
  await address().fill(`${base}/dos`);
  await address().press("Enter");
  await expect.poll(async () => (await pageText()).includes("Llegaste al límite") && (await pageText()).includes("/dos")).toBe(true);

  await tab("Tiempo").click();
  await expect(win.getByText("1 min / 1 min")).toBeVisible();
});
