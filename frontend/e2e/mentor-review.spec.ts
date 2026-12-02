import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const HERE = dirname(fileURLToPath(import.meta.url));

test("la revisión del plan muestra entregables y puede modificar el temario", async () => {
  const env = sandboxEnv(); const vault = join(env.NV_E2E_HOME, "NoteVault");
  const base = join(vault, "Programación", "2.1 Python");
  const topic = "2.1.0 Getting started with Python"; const dir = join(base, topic);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(vault, "Programación", "Programación.resumen.md"), "---\nsubject: programming\ntitle: Programación\n---\n# Programación\n");
  writeFileSync(join(dir, `${topic}.md`), `---\ntype: teorica\nsubject: programming\ntitle: ${topic}\n---\n# ${topic}\n`);
  writeFileSync(join(dir, `${topic}.practica.md`), `---\ntype: practica\nsubject: programming\ntitle: ${topic}\nskills: [implement]\n---\n# Práctica\n`);
  writeFileSync(join(dir, `${topic} — mapa.canvas`), '{"nodes":[],"edges":[]}');
  const plansDir = join(vault, ".notevault", "mentor", "plans"); mkdirSync(plansDir, { recursive: true });
  const id = "2026-10-06_2027-04-05"; const folder = `Programación/2.1 Python/${topic}`;
  const plan = { id, name: "Ruta de prueba", start: "2026-10-06", end: "2027-04-05", structure: "areas", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", preconditions: { start: "2026-10-06", end: "2027-04-05", minutesPerDay: 60, studyDays: [1, 2, 3, 4, 5], pace: "intenso", subjects: ["Programación"], levels: {}, goalIds: [], deliverables: "ask" }, subplans: [{ id: "backend", area: "Backend", areaId: "backend", objective: "Aprender Python", groups: [{ id: "lang-python", title: "Lenguaje: Python", kind: "language", order: 1 }], topics: [{ folder, title: topic, targetWeek: 1, estMinutes: 60, group: "lang-python" }], weeks: [], requiredGoals: [] }] };
  const planFile = join(plansDir, `${id}.json`); writeFileSync(planFile, JSON.stringify(plan));
  let app: ElectronApplication | undefined;
  try {
    app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"], cwd: join(HERE, ".."), env });
    const win = await app.firstWindow();
    const errors: string[] = [];
    win.on("pageerror", (error) => errors.push(error.message));
    try { await win.waitForSelector("#sidebarLinks", { timeout: 30_000 }); }
    catch { throw new Error(`La aplicación no cargó: ${win.url()} · ${errors.join("; ")} · ${(await win.locator("body").innerText()).slice(0, 500)}`); }
    await win.locator("#sidebarLinks").getByRole("button", { name: /^Mentor/ }).click();
    await expect(win.getByText("Ruta de prueba").first()).toBeVisible({ timeout: 30_000 });
    await win.getByRole("radio", { name: "Planeación", exact: true }).click();
    await win.getByRole("button", { name: /Backend/ }).first().click();
    await win.getByRole("tab", { name: "Temas Backend" }).click();
    await expect(win.getByTestId("group-tabs")).toBeVisible({ timeout: 30_000 });
    await win.getByTestId("group-tabs").getByText("Lenguaje: Python").click();
    await win.getByRole("button", { name: "Verificar plan" }).first().click();
    const dialog = win.getByRole("dialog", { name: /Plan · Lenguaje: Python/ });
    await expect(dialog.getByLabel("Teoría: creado")).toBeVisible();
    await expect(dialog.getByLabel("Canvas: creado")).toBeVisible();
    await expect(dialog.getByLabel("Práctica: creado")).toBeVisible();
    await dialog.getByRole("button", { name: "Modificar plan" }).click();
    await dialog.getByRole("button", { name: "Quitar de la ruta" }).click();
    await expect.poll(() => JSON.parse(readFileSync(planFile, "utf8")).subplans[0].topics[0].route).toBe("skipped");
    await expect(dialog.getByRole("button", { name: "Restaurar a la ruta" })).toBeVisible();
    await dialog.getByRole("button", { name: "Restaurar a la ruta" }).click();
    await expect.poll(() => JSON.parse(readFileSync(planFile, "utf8")).subplans[0].topics[0].route ?? "core").toBe("core");
  } finally { await app?.close(); }
});
