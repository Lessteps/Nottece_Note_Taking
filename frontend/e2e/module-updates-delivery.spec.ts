import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { sandboxEnv } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");
test.setTimeout(120_000);

const asset = (manifest: string) =>
  join(resolve(delivery!), "modules", JSON.parse(readFileSync(join(delivery!, "dist-electron", manifest), "utf8")).assetName as string);

test("quien viene de la versión con todo incluido recupera sus módulos, y se actualizan solos", async () => {
  const env = sandboxEnv();
  const home = env.NV_E2E_HOME;
  const releases = join(home, "releases");
  const finance = join(home, "NoteVault/.notevault/finanzas/2026/11/2026-11-03.json");
  const project = join(home, "NoteVault/.notevault/proyectos/p1/p1.md");
  for (const [file, text] of [[finance, "[]\n"], [project, "---\nid: p1\nname: Casa\n---\n"]] as const) {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, text);
  }
  const goOnline = () => symlinkSync(join(resolve(delivery!), "modules"), releases, "junction");
  const pkg = join(home, ".notevault/module-packages/finanzas.pkg");

  let app: ElectronApplication | undefined;
  const start = async () => {
    await app?.close();
    app = await electron.launch({
      args: ["-r", resolve("e2e/fake-releases.cjs"), process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"],
      env: { ...env, NV_E2E_RELEASES: releases },
    });
    const page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await expect(rail).toBeVisible();
    return {
      page,
      notice: page.getByRole("region", { name: "Avisos de módulos" }),
      module: (name: string) => rail.getByRole("button", { name, exact: true }),
    };
  };
  try {
    // The data of v0.1.0 is there, the modules are not. Without connection the offer stays and says why it failed.
    let ui = await start();
    await expect(ui.notice).toContainText("Esta bóveda tiene datos de Finanzas y Proyectos. Instala los módulos");
    await ui.notice.getByRole("button", { name: "Instalar", exact: true }).click();
    await expect(ui.page.getByText(/No se pudo descargar el módulo oficial/)).toBeVisible();
    await expect(ui.notice).toContainText("Finanzas y Proyectos");

    goOnline();
    await ui.notice.getByRole("button", { name: "Instalar", exact: true }).click();
    await expect(ui.module("Finanzas")).toBeVisible();
    await expect(ui.module("Proyectos")).toBeVisible();
    await expect(ui.notice).toHaveCount(0);

    // The app is updated while there is no connection: it opens, says so, and updates by itself later.
    rmSync(releases);
    writeFileSync(pkg, gzipSync(JSON.stringify({ format: 1, backend: "throw new Error('old code must not run')", files: {} })));
    ui = await start();
    await expect(ui.notice).toContainText("Actualización pendiente: Finanzas.");
    await expect(ui.module("Finanzas")).toHaveCount(0);
    await expect(ui.module("Proyectos")).toBeVisible();
    await ui.page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    const card = ui.page.getByRole("article", { name: "Finanzas", exact: true });
    await expect(card.getByText("Actualización pendiente", { exact: true })).toBeVisible();
    goOnline();
    await expect(card.getByText("Activo", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(ui.notice).toHaveCount(0);
    await expect(ui.module("Finanzas")).toBeVisible();
    expect(readFileSync(pkg).equals(readFileSync(asset("finance-catalog.json")))).toBe(true);

    // With connection nobody has to notice.
    writeFileSync(pkg, gzipSync(JSON.stringify({ format: 1, backend: "", files: {} })));
    ui = await start();
    await expect(ui.module("Finanzas")).toBeVisible();
    await expect(ui.notice).toHaveCount(0);

    // Uninstalling is an answer: it is not offered again.
    await ui.page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    await ui.page.getByRole("article", { name: "Finanzas", exact: true }).getByRole("button", { name: "Desinstalar", exact: true }).click();
    await expect(ui.module("Finanzas")).toHaveCount(0);
    ui = await start();
    await expect(ui.module("Proyectos")).toBeVisible();
    await expect(ui.notice).toHaveCount(0);

    // A damaged file is still reported as damaged, not as an update.
    writeFileSync(join(home, ".notevault/module-packages/proyectos.pkg"), "cut");
    ui = await start();
    await ui.page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    await expect(ui.page.getByRole("article", { name: "Proyectos", exact: true }).getByText("Paquete dañado", { exact: true })).toBeVisible();
    expect(readFileSync(finance, "utf8")).toBe("[]\n");
    expect(readFileSync(project, "utf8")).toContain("name: Casa");
  } finally {
    await app?.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("desinstalar un módulo gana a su actualización en curso", async () => {
  const env = sandboxEnv();
  const home = env.NV_E2E_HOME;
  const slow = join(home, "releases-slow");
  const packages = join(home, ".notevault/module-packages");
  mkdirSync(packages, { recursive: true });
  for (const id of ["alimentacion", "finanzas", "proyectos"]) writeFileSync(join(packages, `${id}.pkg`), gzipSync('{"format":1}'));
  symlinkSync(join(resolve(delivery!), "modules"), join(home, "releases"), "junction");
  writeFileSync(slow, "");
  const app = await electron.launch({
    args: ["-r", resolve("e2e/fake-releases.cjs"), process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"],
    env: { ...env, NV_E2E_RELEASES: join(home, "releases") },
  });
  try {
    const page = await app.firstWindow();
    const card = (name: string) => page.getByRole("article", { name, exact: true });
    const uninstall = async (name: string) => {
      await card(name).getByRole("button", { name: "Desinstalar", exact: true }).click();
      await expect(card(name).getByText("No instalado", { exact: true })).toBeVisible();
    };
    // Finanzas is downloading, Alimentación and Proyectos wait for their turn.
    await page.getByRole("region", { name: "Avisos de módulos" }).getByRole("button", { name: "Actualizar ahora", exact: true }).click();
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    await uninstall("Proyectos");
    await expect(card("Finanzas").getByRole("progressbar")).toBeVisible();
    await uninstall("Finanzas");
    // Cancelling keeps the module pending, and it can be updated from its card.
    await expect(card("Alimentación").getByRole("progressbar")).toBeVisible();
    await card("Alimentación").getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(card("Alimentación").getByRole("progressbar")).toHaveCount(0);
    rmSync(slow);
    // Nor does the automatic retry (15 s) bring back what was just cancelled.
    await page.waitForTimeout(17_000);
    await expect(card("Alimentación").getByText("Actualización pendiente", { exact: true })).toBeVisible();
    await expect(page.getByText(/No se pudo descargar/)).toHaveCount(0);
    // Asking for it by hand brings the retry back: it fails without connection, and later updates on its own.
    rmSync(join(home, "releases"));
    await card("Alimentación").getByRole("button", { name: "Actualizar", exact: true }).click();
    await expect(card("Alimentación").getByText(/No se pudo descargar/)).toBeVisible();
    symlinkSync(join(resolve(delivery!), "modules"), join(home, "releases"), "junction");
    await expect(card("Alimentación").getByText("Activo", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("region", { name: "Avisos de módulos" })).toHaveCount(0);
    await expect(card("Finanzas").getByText("No instalado", { exact: true })).toBeVisible();
    await expect(card("Proyectos").getByText("No instalado", { exact: true })).toBeVisible();
    await expect(page.getByText(/No se pudo descargar/)).toHaveCount(0);
  } finally {
    await app.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("la primera vez pregunta qué usar, instala lo elegido y se puede omitir", async () => {
  const run = async (scenario: (page: Page, relaunch: () => Promise<Page>) => Promise<void>) => {
    const env = sandboxEnv();
    symlinkSync(join(resolve(delivery!), "modules"), join(env.NV_E2E_HOME, "releases"), "junction");
    let app: ElectronApplication | undefined;
    const launch = async () => {
      await app?.close();
      app = await electron.launch({
        args: ["-r", resolve("e2e/fake-releases.cjs"), process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"],
        env: { ...env, NV_E2E_RELEASES: join(env.NV_E2E_HOME, "releases") },
      });
      const page = await app.firstWindow();
      await expect(page.getByRole("navigation", { name: "Módulos", exact: true })).toBeVisible();
      return page;
    };
    try {
      await scenario(await launch(), launch);
    } finally {
      await app?.close();
      rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
    }
  };
  const welcome = (page: Page) => page.getByRole("group", { name: "¿Qué quieres usar?" });
  const module = (page: Page, name: string) => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name, exact: true });

  await run(async (page) => {
    await welcome(page).getByRole("checkbox", { name: "Alimentación" }).check();
    await welcome(page).getByRole("checkbox", { name: "Proyectos" }).check();
    await page.getByRole("region", { name: "Avisos de módulos" }).getByRole("button", { name: "Instalar", exact: true }).click();
    await expect(module(page, "Alimentación")).toBeVisible();
    await expect(module(page, "Proyectos")).toBeVisible();
    await expect(module(page, "Finanzas")).toHaveCount(0);
    await expect(welcome(page)).toHaveCount(0);
  });
  await run(async (page, relaunch) => {
    // The app can be used without answering.
    await module(page, "Notas").click();
    await expect(welcome(page)).toBeVisible();
    await page.getByRole("region", { name: "Avisos de módulos" }).getByRole("button", { name: "Ahora no", exact: true }).click();
    await expect(welcome(page)).toHaveCount(0);
    const again = await relaunch();
    await again.waitForTimeout(1500);
    await expect(welcome(again)).toHaveCount(0);
  });
});

test("«Ahora no» no vuelve a preguntar", async () => {
  const env = sandboxEnv();
  const file = join(env.NV_E2E_HOME, "NoteVault/.notevault/alimentacion/2026/11/2026-11-03.json");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, "{}\n");
  const launch = () => electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const notice = page.getByRole("region", { name: "Avisos de módulos" });
    await expect(notice).toContainText("Esta bóveda tiene datos de Alimentación. Instala el módulo");
    await notice.getByRole("button", { name: "Ahora no", exact: true }).click();
    await expect(notice).toHaveCount(0);
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await expect(page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByRole("region", { name: "Avisos de módulos" })).toHaveCount(0);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
