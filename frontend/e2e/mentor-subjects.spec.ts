import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

// window.prompt() throws in Electron, so jsdom tests alone cannot prove these buttons work.
test("Mentor crea y renombra asignaturas con el diálogo de la app", async () => {
  const env = sandboxEnv();
  const plans = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "mentor", "plans");
  mkdirSync(plans, { recursive: true });
  const file = join(plans, "plan-asignaturas.json");
  writeFileSync(file, JSON.stringify({
    id: "plan-asignaturas", name: "Plan con asignaturas", start: "2026-10-06", end: "2027-04-05",
    subplans: [{
      id: "s1", area: "Backend", objective: "Aprender", weeks: [], requiredGoals: [], groups: [{ id: "g1", title: "Python" }],
      topics: [{ folder: "Programación/Backend/Variables", title: "Variables", targetWeek: 1, estMinutes: 30, group: "g1" }],
    }],
  }));
  const titles = () => (JSON.parse(readFileSync(file, "utf8")).subplans[0].groups as { title: string }[]).map((g) => g.title);
  const app = await electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu", `--user-data-dir=${join(env.NV_E2E_HOME, "profile")}`],
    cwd: join(dirname(fileURLToPath(import.meta.url)), ".."),
    env,
  });

  try {
    const win = await app.firstWindow();
    const modules = win.locator("nav[aria-label='Módulos']");
    await modules.getByRole("button", { name: "Mentor", exact: true }).click({ timeout: 30_000 });
    await win.getByTestId("mentor-mode-planeacion").click();
    await win.getByRole("button", { name: /^Backend/ }).first().click();
    await win.getByRole("tab", { name: /^Temas/ }).click();

    const dialog = win.getByRole("dialog");
    await win.getByTestId("create-group-btn").click();
    await dialog.getByRole("textbox").fill("FastAPI");
    await dialog.getByRole("button", { name: "Crear", exact: true }).click();
    await expect.poll(titles).toContain("FastAPI");

    await win.getByTestId("group-tabs-g1").click();
    await win.getByTitle("Renombrar la asignatura «Python»").click();
    await expect(dialog.getByRole("textbox")).toHaveValue("Python");
    await dialog.getByRole("textbox").fill("Python avanzado");
    await dialog.getByRole("button", { name: "Renombrar", exact: true }).click();
    await expect.poll(titles).toContain("Python avanzado");
  } finally {
    await app.close();
  }
});
