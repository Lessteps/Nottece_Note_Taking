import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { todayIso } from "../src/core/dates";
import { ProjectManager } from "../src/core/projectManager";
import { expectPaletteGoTo, installOfficial, sandboxEnv, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("Proyectos se reinstala sin perder el tablero ni interrumpir Metas, Calendario o Mentor", async () => {
  const env = sandboxEnv();
  const manager = new ProjectManager(join(env.NV_E2E_HOME, "NoteVault"));
  const day = todayIso();
  const launch = () => electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  let app: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    app = await launch();
    let page = await app.firstWindow();
    const rail = () => page.getByRole("navigation", { name: "Módulos", exact: true });
    const projectButton = () => rail().getByRole("button", { name: "Proyectos", exact: true });
    const viewHome = () => rail().getByRole("button", { name: "Vista General", exact: true }).click();
    const section = () => page.locator("#proyectos-section");
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    await viewHome();
    await expect(page.getByTestId("toggle-agenda")).toBeVisible();
    await expect(projectButton()).toHaveCount(0);
    await expect(section()).toHaveCount(0);
    await expect(page.locator("#metas-section")).toHaveCount(0); // Goals is not installed either
    await expect(call("projects_list")).rejects.toThrow(/método/i);
    await expectPaletteGoTo(page, "Proyectos", false);
    await installOfficial(app, page, "Mentor", "mentor");
    await expect(call("mentor_brief", {})).resolves.toBeDefined();
    await expect.poll(async () => (await call("mentor_panels") as { loading: boolean }).loading).toBe(false);

    const manifest = JSON.parse(readFileSync(join(delivery!, "dist-electron", "projects-catalog.json"), "utf8"));
    const official = join(delivery!, "modules", manifest.assetName);
    const local = join(env.NV_E2E_HOME, ".notevault", "module-packages", "proyectos.pkg");
    const card = () => page.getByRole("article", { name: "Proyectos", exact: true });
    const manage = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tienda", exact: true }).click();
    const close = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Vista General", exact: true }).click();
    const install = async () => {
      await manage();
      await expect(card().getByText("No instalado", { exact: true })).toBeVisible();
      await app!.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
      }, official);
      await card().getByRole("button", { name: "Importar archivo oficial" }).click();
      await expect(card().getByText("Activo", { exact: true })).toBeVisible();
      await close();
      await expect(section()).toBeVisible();
      expect(readFileSync(local).equals(readFileSync(official))).toBe(true);
    };
    await install();
    await expectPaletteGoTo(page, "Proyectos", true);
    const project = await call("projects_create", { name: "Proyecto QA", status: "En curso", deadline: day, in_calendar: true }) as { id: string };
    const issue = await call("projects_issue_create", project.id, { title: "Entrega QA", due: day, in_calendar: true }) as { id: string };
    const occurrence = `issue:${project.id}/${issue.id}`;
    const calendar = async () => (await call("cal_range", day, day) as Record<string, Array<{ id: string }>>)[day] ?? [];
    expect(await calendar()).toEqual(expect.arrayContaining([expect.objectContaining({ id: occurrence })]));
    await projectButton().click();
    await expect(page.getByRole("main").getByRole("button", { name: "Nuevo proyecto", exact: true })).toBeVisible();
    await viewHome();
    await expect(section().getByText("Proyecto QA", { exact: true })).toBeVisible();
    await page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    const reminder = () => page.getByText(/Entrega QA/).filter({ visible: true });
    await expect(reminder().first()).toBeVisible();
    await viewHome();
    const files = [manager.projectPath(project.id), manager.issuePath(project.id, issue.id)];
    const original = files.map((file) => readFileSync(file));
    const checkFiles = () => files.forEach((file, index) => expect(readFileSync(file)).toEqual(original[index]));

    await manage();
    await uninstallKeepingData(card());
    await expect(card().getByText("No instalado", { exact: true })).toBeVisible();
    await close();
    await expect(section()).toHaveCount(0);
    await expect(page.locator("#metas-section")).toHaveCount(0); // Goals is not installed either
    expect(existsSync(local)).toBe(false);
    await expect(call("projects_issue_delete", project.id, issue.id)).rejects.toThrow(/método/i);
    await expectPaletteGoTo(page, "Proyectos", false);
    await expect(call("cal_set_done", day, occurrence, true)).rejects.toThrow(/Proyectos no está disponible/);
    await expect(call("mentor_plan_project_create", {})).rejects.toThrow(/Proyectos no está disponible/);
    await expect(call("mentor_brief", {})).resolves.toBeDefined();
    expect(await calendar()).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: occurrence })]));
    await page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Calendario", exact: true }).click();
    await expect(reminder()).toHaveCount(0);
    await viewHome();
    checkFiles();

    await install();
    await expect(section().getByText("Proyecto QA", { exact: true })).toBeVisible();
    expect(await calendar()).toEqual(expect.arrayContaining([expect.objectContaining({ id: occurrence })]));
    checkFiles();
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await viewHome();
    await expect(section().getByText("Proyecto QA", { exact: true })).toBeVisible();
    checkFiles();
  } finally {
    await app?.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
