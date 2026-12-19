import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

test("Mentor refleja cambios en los planes mientras sigue abierto", async () => {
  const env = sandboxEnv();
  const plans = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "mentor", "plans");
  mkdirSync(plans, { recursive: true });
  const initial = { id: "plan-inicial", name: "Primer plan", start: "2026-10-06", end: "2027-04-05", subplans: [] };
  writeFileSync(join(plans, `${initial.id}.json`), JSON.stringify(initial));
  const app = await electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu", `--user-data-dir=${join(env.NV_E2E_HOME, "profile")}`],
    cwd: join(dirname(fileURLToPath(import.meta.url)), ".."),
    env,
  });

  try {
    const win = await app.firstWindow();
    await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
    await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Mentor", exact: true }).click({ timeout: 30_000 });
    const selector = win.getByTestId("mentor-plan-selector-btn");
    await expect(selector).toContainText(initial.name);
    await selector.click();
    await expect(win.getByTestId(`plan-option-${initial.id}`)).toBeVisible();

    const created = { ...initial, id: "plan-externo", name: "Creado desde disco" };
    const file = join(plans, `${created.id}.json`);
    writeFileSync(file, JSON.stringify(created));
    const option = win.getByTestId(`plan-option-${created.id}`);
    await expect(option).toContainText(created.name);
    await expect(selector).toContainText(initial.name);
    await option.click();
    const header = win.getByTestId("plan-head");
    await expect(header).toContainText(created.name);

    const renamed = "Editado desde disco";
    writeFileSync(`${file}.tmp`, JSON.stringify({ ...created, name: renamed }));
    renameSync(`${file}.tmp`, file);
    await expect(header).toContainText(renamed);
    await expect(selector).toContainText(renamed);

    const internal = { id: created.id, name: "Editado desde Electron" };
    await win.getByTestId("mentor-mode-planeacion").click();
    await win.getByTestId("plan-menu").locator("summary").click();
    await win.getByTestId("plan-action-rename").click();
    const dialog = win.getByRole("dialog");
    await dialog.getByRole("textbox").fill(internal.name);
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(header).toContainText(internal.name);
    await expect(selector).toContainText(internal.name);

    unlinkSync(file);
    await expect(selector).toContainText(initial.name);
    await selector.click();
    await expect(option).toHaveCount(0);
  } finally {
    await app.close();
  }
});
