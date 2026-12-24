import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { todayIso } from "../src/core/dates";
import { addSource } from "../src/core/english/sources";
import { ExerciseManager } from "../src/core/exerciseManager";
import { FinanceManager } from "../src/core/financeManager";
import { GoalManager } from "../src/core/goalManager";
import { HabitManager } from "../src/core/habitManager";
import { NutritionManager } from "../src/core/nutritionManager";
import { ProjectManager } from "../src/core/projectManager";
import { WEEKDAY_KEYS } from "../src/core/vaultFormat";
import { sandboxEnv, storeButton, uninstallKeepingData } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
test.skip(!delivery, "Requiere el build de distribución modular");

test("los nueve módulos coexisten y sobreviven dos ciclos de reinstalación", async () => {
  test.setTimeout(180_000);
  const env = sandboxEnv();
  const vault = join(env.NV_E2E_HOME, "NoteVault");
  const now = new Date();
  const day = todayIso(now);
  const projects = new ProjectManager(vault);
  const project = projects.create("Proyecto combinado", { status: "En curso" });
  const goals = new GoalManager(vault);
  const goal = goals.create_goal("Meta combinada", { in_overview: true });
  const habits = new HabitManager(vault);
  habits.addHabit("Hábito combinado", "⭐");
  const transcript = join(vault, "Combinado.srt");
  writeFileSync(transcript, "1\n00:00:01,000 --> 00:00:05,000\nTest transcript.\n");
  const source = addSource(vault, { title: "Podcast combinado", kind: "podcast", media: "", transcript });
  // It ended long ago: opening the app has nothing to update in it.
  const planFile = join(vault, ".notevault", "mentor", "plans", "plan-combinado.json");
  mkdirSync(dirname(planFile), { recursive: true });
  writeFileSync(planFile, JSON.stringify({ id: "plan-combinado", name: "Plan combinado", start: "2026-01-05", end: "2026-02-28", subplans: [] }));
  /** Those with a section in the overview. */
  const inOverview = (id: string) => !["player", "mentor", "web"].includes(id);
  const bookmarks = join(vault, ".notevault", "web", "marcadores.json");
  mkdirSync(dirname(bookmarks), { recursive: true });
  writeFileSync(bookmarks, JSON.stringify([{ title: "Sitio combinado", url: "https://example.com/" }]));
  const modules = [
    { id: "ejercicio", label: "Ejercicio", catalog: "exercise", read: "ex_list", args: [], file: new ExerciseManager(vault).day_path(now) },
    { id: "finanzas", label: "Finanzas", catalog: "finance", read: "fin_sidebar", args: [], file: new FinanceManager(vault).dayPath(day) },
    { id: "alimentacion", label: "Alimentación", catalog: "nutrition", read: "nutri_day", args: [day], file: new NutritionManager(vault).dayPath(day) },
    { id: "proyectos", label: "Proyectos", catalog: "projects", read: "projects_list", args: [], file: projects.projectPath(project.id) },
    { id: "player", label: "Reproductor de inglés", catalog: "player", read: "en_source_list", args: [], file: join(vault, ".notevault", "estudio", "fuentes", `${source.id}.json`) },
    { id: "metas", label: "Metas", catalog: "goals", read: "goals_list", args: [], file: goals.goal_path(goal.id) },
    { id: "habits", label: "Hábitos", catalog: "habits", read: "habits_list", args: [], file: habits._configPath },
    { id: "mentor", label: "Mentor", catalog: "mentor", read: "mentor_plan_list", args: [], file: planFile },
    { id: "web", label: "Navegador Web", catalog: "web", read: "web_overview", args: [], file: bookmarks },
  ].map((module) => ({
    ...module,
    official: join(delivery!, "modules", JSON.parse(readFileSync(join(delivery!, "dist-electron", `${module.catalog}-catalog.json`), "utf8")).assetName),
    installed: join(env.NV_E2E_HOME, ".notevault", "module-packages", `${module.id}.pkg`),
  }));
  const launch = () => electron.launch({ args: [process.env.NV_EXERCISE_APP_PATH || delivery!, "--no-sandbox", "--disable-gpu"], env });
  let app: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    app = await launch();
    let page = await app.firstWindow();
    const errors: string[] = [];
    const watch = () => page.on("pageerror", (error) => errors.push(error.message));
    watch();
    const call = (method: string, ...args: unknown[]) => page.evaluate(({ method, args }) => {
      const { nv } = window as unknown as { nv: { invoke(method: string, args: unknown[]): Promise<unknown> } };
      return nv.invoke(method, args);
    }, { method, args });
    const viewHome = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Vista General", exact: true }).click();
    const manage = () => storeButton(page).click();
    const close = () => page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Vista General", exact: true }).click();
    const card = (mod: typeof modules[number]) => page.getByRole("article", { name: mod.label, exact: true });
    const section = (mod: typeof modules[number]) => page.locator(`#${mod.id}-section`);
    const install = async (mod: typeof modules[number]) => {
      await manage();
      await app!.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog;
      }, mod.official);
      await card(mod).getByRole("button", { name: "Importar archivo oficial", exact: true }).click();
      await expect(card(mod).getByText("Activo", { exact: true })).toBeVisible();
      await close();
      expect(existsSync(mod.installed)).toBe(true);
      if (inOverview(mod.id)) await expect(section(mod)).toBeVisible();
      await expect(call(mod.read, ...mod.args)).resolves.toBeDefined();
    };
    await viewHome();
    for (const mod of modules) await install(mod);
    const exercise = await call("ex_save", "", { name: "Entrenamiento combinado", day: WEEKDAY_KEYS[(now.getDay() + 6) % 7] }) as { id: string };
    await call("ex_mark", day, exercise.id, true, 35, 5);
    await call("fin_add", day, { what: "Ingreso combinado", type: "ingreso", amount_cents: 53100 });
    await call("nutri_item_add", day, "desayuno", { name: "Comida combinada", calories: 200 });
    const baseline = modules.map(({ file }) => readFileSync(file));
    const checkData = () => modules.forEach(({ file }, i) => expect(readFileSync(file)).toEqual(baseline[i]));
    const checkSections = async () => {
      await expect(section(modules[0]!).getByText("Entrenamiento combinado", { exact: true }).first()).toBeVisible();
      await expect(section(modules[1]!)).toContainText(/531/);
      await expect(section(modules[2]!).getByText("Comida combinada", { exact: true })).toBeVisible();
      await expect(section(modules[3]!).getByText("Proyecto combinado", { exact: true })).toBeVisible();
      await expect(call("en_source_list")).resolves.toMatchObject({ items: [expect.objectContaining({ id: source.id })] });
      await expect(section(modules[5]!).getByText("Meta combinada", { exact: true }).first()).toBeVisible();
      await expect(section(modules[6]!).getByText("Hábito combinado", { exact: true })).toBeVisible();
      await expect(call("mentor_plan_list")).resolves.toMatchObject([{ name: "Plan combinado" }]);
      await expect(call("web_overview")).resolves.toMatchObject({ bookmarks: [expect.objectContaining({ title: "Sitio combinado" })] });
    };
    for (const sequence of [modules, [...modules].reverse()]) {
      for (const mod of sequence) {
        await manage();
        await uninstallKeepingData(card(mod));
        await expect(card(mod).getByText("No instalado", { exact: true })).toBeVisible();
        await close();
        expect(existsSync(mod.installed)).toBe(false);
        if (inOverview(mod.id)) await expect(section(mod)).toHaveCount(0);
        await expect(page.getByTestId("toggle-agenda")).toBeVisible();
        await expect(call(mod.read, ...mod.args)).rejects.toThrow(/método/i);
        for (const sibling of modules.filter((item) => item !== mod)) {
          if (inOverview(sibling.id)) await expect(section(sibling)).toBeVisible();
          await expect(call(sibling.read, ...sibling.args)).resolves.toBeDefined();
        }
        checkData();
        await install(mod);
        await checkSections();
        checkData();
      }
    }
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    watch();
    await viewHome();
    await checkSections();
    checkData();

    // Now removing the data too: each file goes to the trash as it was, and nothing of it comes back with the module.
    const recording = join(vault, "Inglés", "Fuentes", "Grabaciones", "voz.webm");
    mkdirSync(dirname(recording), { recursive: true });
    writeFileSync(recording, "voice");
    for (const [i, mod] of modules.entries()) {
      const mine = mod.id === "player" ? [mod.file, recording] : [mod.file];
      const original = mod.id === "player" ? [baseline[i]!, Buffer.from("voice")] : [baseline[i]!];
      await manage();
      await card(mod).getByRole("button", { name: "Desinstalar", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: `Desinstalar ${mod.label}`, exact: true });
      await dialog.getByRole("radio", { name: /^Eliminar también mis datos/ }).check();
      await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
      await expect(dialog).toContainText(vault);
      expect(mine.map((file) => existsSync(file))).toEqual(mine.map(() => true));
      await dialog.getByRole("button", { name: "Desinstalar y mover los datos", exact: true }).click();
      await expect(card(mod).getByText("No instalado", { exact: true })).toBeVisible();
      expect(mine.map((file) => existsSync(file))).toEqual(mine.map(() => false));
      const trash = join(vault, ".notevault", ".papelera", "modulos", mod.id);
      const [stamp] = readdirSync(trash);
      expect(mine.map((file) => readFileSync(join(trash, stamp!, relative(vault, file))))).toEqual(original);
      for (const sibling of modules.slice(i + 1)) expect(existsSync(sibling.file)).toBe(true);
      await close();
      await expect(page.getByTestId("toggle-agenda")).toBeVisible();
      await expect(call("cal_range", day, day)).resolves.toBeDefined();
    }
    expect(existsSync(transcript)).toBe(true); // it was outside the folders of the player
    for (const mod of modules) await install(mod);
    await expect(call("projects_list")).resolves.toEqual([]);
    await expect(call("goals_list")).resolves.toEqual([]);
    await expect(call("mentor_plan_list")).resolves.toEqual([]);
    await expect(call("en_source_list")).resolves.toMatchObject({ items: [] });
    await expect(section(modules[1]!)).not.toContainText(/531/);
    await expect(section(modules[2]!)).not.toContainText("Comida combinada");

    // From the trash each one comes back whole, with its module running, and what is left can be emptied.
    await manage();
    await page.getByRole("button", { name: "Papelera", exact: true }).click();
    const trashDialog = page.getByRole("dialog", { name: "Papelera", exact: true });
    for (const mod of modules) {
      await trashDialog.getByRole("button", { name: new RegExp(`^Restaurar los datos de ${mod.label},`) }).last().click();
      await expect.poll(() => existsSync(mod.file) && readFileSync(mod.file).equals(baseline[modules.indexOf(mod)]!)).toBe(true);
    }
    expect(readFileSync(recording, "utf8")).toBe("voice");
    await expect(trashDialog.getByRole("button", { name: "Vaciar papelera", exact: true })).toBeEnabled();
    await trashDialog.getByRole("button", { name: "Vaciar papelera", exact: true }).click();
    await trashDialog.getByRole("button", { name: "Vaciar papelera", exact: true }).click();
    await expect(trashDialog).toContainText("está vacía");
    expect(readdirSync(join(vault, ".notevault", ".papelera"))).toEqual([]);
    await page.keyboard.press("Escape");
    await close();
    await checkSections();
    checkData();
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
