import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

test("la práctica diaria requiere fundamentos y un repositorio, sin bloquear ejercicios de tema", async () => {
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  const plans = join(vault, ".notevault", "mentor", "plans");
  const topic = "22.1 Software engineering";
  const topicDir = join(vault, "Programación", "22 Software Engineering", topic);
  const backendDir = join(vault, "Programación", "4 Backend", "4.1 HTTP");
  const exercise = `Programación/22 Software Engineering/${topic}/Ejercicios/explain/one.md`;
  mkdirSync(join(topicDir, "Ejercicios", "explain"), { recursive: true });
  mkdirSync(backendDir, { recursive: true });
  mkdirSync(join(vault, "Programación", "programming_practice"), { recursive: true });
  mkdirSync(plans, { recursive: true });
  writeFileSync(join(vault, "Programación", "Programación.resumen.md"), "---\nsubject: programming\n---\n# Programación\n");
  writeFileSync(join(topicDir, `${topic}.md`), `---\ntype: teorica\nsubject: programming\ntitle: ${topic}\n---\n# ${topic}\n`);
  writeFileSync(join(topicDir, `${topic}.practica.md`), `---\ntype: practica\nsubject: programming\ntitle: ${topic}\nskills: [explain]\nmin_per_skill: 1\ntarget_difficulty: 1\nexam: none\n---\n# Practice\n`);
  writeFileSync(join(backendDir, "4.1 HTTP.practica.md"), "---\ntype: practica\nsubject: programming\ntitle: 4.1 HTTP\nskills: [explain]\n---\n# Practice\n");
  writeFileSync(join(vault, ...exercise.split("/")), "---\ntype: exercise\nid: normal-exercise\nsubject: programming\ntitle: Normal exercise\nmode: explain\ndifficulty: 1\n---\n\n## Statement\nExplain a requirement.\n");
  const id = "2026-10-06_2027-04-05";
  const planFile = join(plans, `${id}.json`);
  const plan = { id, name: "Ruta de prueba", start: "2026-10-06", end: "2027-04-05", structure: "areas", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", preconditions: { start: "2026-10-06", end: "2027-04-05", minutesPerDay: 60, studyDays: [1, 2, 3, 4, 5, 6, 7], pace: "intenso", subjects: ["Programación"], levels: {}, goalIds: [], deliverables: "no" }, programmingPractice: { kata: { days: [1, 2, 3, 4, 5, 6, 7], minutesPerDay: 25 } }, subplans: [
    { id: "software", area: "Software Engineering", areaId: "software-engineering", objective: "Aprender", groups: [{ id: "foundation", title: "Fundamentos", kind: "knowledge", order: 0 }], topics: [{ folder: `Programación/22 Software Engineering/${topic}`, title: topic, targetWeek: 1, estMinutes: 30, group: "foundation" }], weeks: [], requiredGoals: [] },
    { id: "backend", area: "Backend", areaId: "backend", objective: "Practicar", topics: [{ folder: "Programación/4 Backend/4.1 HTTP", title: "4.1 HTTP", targetWeek: 1, estMinutes: 30 }], weeks: [], requiredGoals: [] },
  ] };
  writeFileSync(planFile, JSON.stringify(plan));
  const app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", `--user-data-dir=${join(env.NV_E2E_HOME, "profile")}`], cwd: join(dirname(fileURLToPath(import.meta.url)), ".."), env });
  try {
    const win = await app.firstWindow();
    const invoke = async (method: string, ...args: unknown[]) => win.evaluate(({ method, args }) => (window as unknown as { nv?: { invoke(method: string, args: unknown[]): Promise<unknown> } }).nv!.invoke(method, args), { method, args });
    await win.waitForSelector("nav[aria-label='Módulos']", { timeout: 30_000 });
    await win.locator("nav[aria-label='Módulos']").getByRole("button", { name: "Mentor", exact: true }).click({ timeout: 30_000 });
    await expect(win.getByText("Ruta de prueba").first()).toBeVisible({ timeout: 30_000 });
    await win.getByTestId("nav-ej:ruta-general").click();
    await expect(win.getByTestId("interactive-route")).toContainText("Software Engineering");
    await expect(win.getByTestId("interactive-route")).toContainText("Backend");
    await win.getByTestId("nav-ej:practicas-diarias").click();
    await expect(win.getByTestId("daily-foundation-required")).toContainText("Software Engineering");
    expect((await invoke("practice_load", exercise) as { title: string }).title).toBe("Normal exercise");
    await expect(invoke("mentor_area_kata_open", { id, areaId: "backend", date: "2026-10-06" })).rejects.toThrow(/fundamentos/i);

    const queued = await invoke("practice_grade", exercise, "A requirement is an agreed observable behavior.", 0, 0, false, "handoff") as { request: string };
    await invoke("practice_reply", exercise, queued.request, JSON.stringify({ score: 100, verdict: "correct", rubric: [], errors: [], feedback: "Correcto", next_step: "Continúa" }));
    await win.getByRole("button", { name: "Actualizar estado" }).click();
    await expect.poll(() => JSON.parse(readFileSync(planFile, "utf8")).subplans[0].topics[0].completedAt ?? null, { timeout: 30_000 }).not.toBeNull();
    await expect.poll(async () => (await invoke("mentor_area_practice", { id }) as { foundation: { remaining: string[] } }).foundation.remaining.length).toBe(0);
    await expect(win.getByRole("button", { name: "Por mi cuenta" })).toBeVisible();
    await win.getByRole("button", { name: "Con IA" }).click();
    await expect(win.getByRole("textbox", { name: "Prompt para preparar el repositorio" })).toHaveValue(/qué carpeta quiero conectar/);
    await win.getByRole("button", { name: "Asistente de Nottece" }).click();
    await expect(win.getByRole("button", { name: "Empezar entrevista" })).toBeVisible();
    const repo = join(env.NV_E2E_HOME, "project"); mkdirSync(repo);
    await app.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [target] })) as typeof dialog.showOpenDialog;
    }, repo);
    await invoke("projects_pick_folder");
    await invoke("mentor_daily_repository_prepare", { id, folder: repo });
    const opened = await invoke("mentor_area_kata_open", { id, areaId: "backend", date: "2026-10-06" }) as { projectRepo: string };
    expect(opened.projectRepo).toBeTruthy();
    const result = await invoke("mentor_projects_scaffold", { id, areaKeys: ["backend"], project: { kind: "daily", title: "Feature", description: "Build a small feature", date: "2026-10-06" } }) as { projects: Array<{ repoDir: string }> };
    expect(readFileSync(join(repo, ...result.projects[0]!.repoDir.split("/"), "README.md"), "utf8")).toContain("Build a small feature");
  } finally { await app.close(); }
});
