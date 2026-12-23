// Takes the screenshots of the store's module pages, with the real app and made-up data.
// Usage: npm run build && node tools/store-screenshots.mjs [output folder]   (default: public/store)
// It runs in its own temporary profile: your vault is not touched.
import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "public", "store"));
mkdirSync(OUT, { recursive: true });
const home = mkdtempSync(join(tmpdir(), "nv-store-shots-"));
const vault = join(home, "NoteVault");

/** Local date `back` days ago. */
const day = (back = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// The player works on the user's own files: a silent recording and its transcript are enough.
const media = join(vault, "Inglés", "Fuentes", "Podcasts");
mkdirSync(media, { recursive: true });
writeFileSync(join(vault, "Inglés", "Inglés.resumen.md"), "---\nsubject: english\n---\n# Inglés\n");
const rate = 8000;
const samples = Buffer.alloc(rate * 60, 128);
const wav = Buffer.alloc(44);
wav.write("RIFF", 0); wav.writeUInt32LE(36 + samples.length, 4); wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(samples.length, 40);
const audio = join(media, "Morning routines.wav");
writeFileSync(audio, Buffer.concat([wav, samples]));
const lines = [
  "Welcome back to the show. Today we talk about morning routines.",
  "Some people wake up at five and go for a run.",
  "Others need two cups of coffee before they can speak.",
  "So, what makes a routine actually work?",
  "The answer is simpler than you might think: start small.",
  "Pick one habit, and do it every day for a month.",
];
const stamp = (s) => `00:00:${String(s).padStart(2, "0")},000`;
const transcript = join(media, "Morning routines.srt");
writeFileSync(transcript, lines.map((text, i) => `${i + 1}\n${stamp(i * 5)} --> ${stamp(i * 5 + 5)}\n${text}\n`).join("\n"));

const sources = join(vault, ".notevault", "estudio", "fuentes");
mkdirSync(sources, { recursive: true });
writeFileSync(join(sources, "s1.json"), JSON.stringify({ id: "s1", kind: "podcast", title: "Morning routines", media: audio, transcript, added: day() }));

// Mentor plans the topics of the vault.
const topics = {
  "4 Backend": ["4.1 HTTP", "4.2 Rutas y controladores", "4.3 Bases de datos", "4.4 Autenticación", "4.5 Pruebas"],
  "5 Frontend": ["5.1 HTML y CSS", "5.2 Componentes", "5.3 Estado", "5.4 Accesibilidad"],
};
const subject = join(vault, "Programación");
mkdirSync(subject, { recursive: true });
writeFileSync(join(subject, "Programación.resumen.md"), "---\nsubject: programming\ntitle: Programación\n---\n# Programación\n");
for (const [area, titles] of Object.entries(topics)) for (const title of titles) {
  const folder = join(subject, area, title);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${title}.md`), `# ${title.slice(4)}\n\nApuntes del tema.\n`);
  writeFileSync(join(folder, `${title}.practica.md`), `---\ntype: practica\nsubject: programming\ntitle: ${title.slice(4)}\nskills: [implement, explain]\n---\n# ${title}\n`);
}

const app = await electron.launch({
  args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  cwd: ROOT,
  env: { ...process.env, NV_E2E_HOME: home },
});
try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1280, 800); });
  const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
  await rail.waitFor();
  const call = (method, ...args) => page.evaluate(({ method, args }) => window.nv.invoke(method, args), { method, args });
  const open = async (name) => {
    await rail.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(1500);
  };
  const go = async (name) => {
    await page.getByRole("button", { name }).first().click();
    await page.waitForTimeout(1200);
  };
  /** Without the sidebar the module has more room. */
  const rails = () => page.keyboard.press("ControlOrMeta+\\");
  /** Saves what is on screen as WebP, several times smaller than PNG; the page itself encodes it. */
  const shot = async (file) => {
    await page.mouse.move(0, 0);
    await rails();
    await page.waitForTimeout(600);
    const png = (await page.screenshot()).toString("base64");
    const webp = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
      canvas.getContext("2d").drawImage(img, 0, 0);
      return canvas.toDataURL("image/webp", 0.85).split(",")[1];
    }, png);
    await rails();
    writeFileSync(join(OUT, `${file}.webp`), Buffer.from(webp, "base64"));
    console.log(file);
  };

  // ── Ejercicio ──
  const today = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"][(new Date().getDay() + 6) % 7];
  const exercises = [];
  for (const name of ["Press de banca", "Remo con barra", "Sentadilla", "Plancha"]) exercises.push(await call("ex_save", "", { name, day: today }));
  for (const back of [0, 7, 14, 21, 28]) {
    for (const [i, ex] of exercises.entries()) if (back || i < 2) await call("ex_mark", day(back), ex.id, true, 40 + i * 10 - back / 7, 8);
  }
  for (const [back, kg] of [[28, 78.4], [21, 77.9], [14, 77.6], [7, 77.1], [0, 76.8]]) await call("ex_weight_add", day(back), kg);
  await open("Ejercicio");
  await shot("ejercicio-1");
  await go(/^Ejercicios/);
  await page.getByText("Biblioteca", { exact: true }).last().click();
  await page.waitForTimeout(2500);
  await shot("ejercicio-2");

  // ── Finanzas ──
  const categories = {};
  for (const [name, icon, colour, kind] of [["Comida", "🍽️", "#ff9632", "gasto"], ["Transporte", "🚌", "#2383e2", "gasto"], ["Hogar", "🏠", "#7c5cff", "gasto"], ["Salario", "💼", "#2f9e44", "ingreso"]]) {
    categories[name] = (await call("fin_category_save", "", { name, icon, colour, kind })).id;
  }
  for (const [back, what, type, amount_cents, category] of [
    [0, "Almuerzo", "gasto", 2_800_000, "Comida"], [0, "Bus", "gasto", 640_000, "Transporte"], [0, "Mercado", "gasto", 18_450_000, "Comida"],
    [1, "Cena", "gasto", 4_200_000, "Comida"], [2, "Internet", "gasto", 8_990_000, "Hogar"], [3, "Taxi", "gasto", 1_850_000, "Transporte"], [4, "Salario", "ingreso", 320_000_000, "Salario"],
  ]) await call("fin_add", day(back), { what, type, amount_cents, category: categories[category] });
  await call("fin_goal_save", "", { name: "Vacaciones", target_cents: 400_000_000, suggested_cents: 25_000_000, show_in_daily: true, cadence: { mode: "rule", rule: "monthly" } });
  await call("fin_account_save", "", { name: "Cuenta de ahorros", type: "banco", icon: "🏦", initial_balance_cents: 520_000_000 });
  await open("Finanzas");
  await go("Diario");
  await shot("finanzas-1");
  await go("Resumen");
  await shot("finanzas-2");

  // ── Alimentación ──
  for (const [meal, name, calories, protein, carbs, fat] of [
    ["desayuno", "Avena con banano", 340, 12, 58, 7], ["desayuno", "Huevos revueltos", 180, 13, 2, 13],
    ["almuerzo", "Pollo con arroz", 560, 42, 65, 12], ["almuerzo", "Ensalada", 90, 3, 12, 4],
  ]) await call("nutri_item_add", day(), meal, { name, calories, protein, carbs, fat, amount: 1, unit: "porción" });
  await call("nutri_water_set", day(), 1250);
  await open("Alimentación");
  await shot("alimentacion-1");

  // ── Proyectos ──
  const project = await call("projects_create", { name: "Mudanza", key: "MUD" });
  const statuses = await call("projects_get", project.id).then((p) => (p.columns ?? p.project?.columns ?? []).map((c) => c.id ?? c)).catch(() => []);
  for (const [i, [title, priority]] of [["Pedir tres presupuestos", 3], ["Empacar la cocina", 2], ["Cambiar la dirección en el banco", 1], ["Firmar el contrato", 4], ["Contratar internet", 2], ["Elegir el apartamento", 3]].entries()) {
    const issue = await call("projects_issue_create", project.id, { title, priority, due: day(-3 - i) });
    const status = statuses[[0, 0, 0, 1, 1, statuses.length - 1][i]];
    if (status) await call("projects_issue_move", project.id, issue.id, status, 0);
  }
  await open("Proyectos");
  await go(/Mudanza/);
  await shot("proyectos-2");
  await page.getByText("Tablero", { exact: true }).last().click();
  await page.waitForTimeout(1200);
  await shot("proyectos-1");

  // ── Metas ──
  for (const [name, icon, back, items] of [
    ["Correr una media maratón", "🏃", -70, ["Correr 5 km sin parar", "Correr 10 km", "Comprar zapatillas", "Inscribirme"]],
    ["Leer 12 libros", "📚", -30, ["Elegir la lista", "Leer 20 minutos al día", "Terminar el primero"]],
    ["Aprender a cocinar", "🍳", -110, ["Diez recetas básicas", "Cocinar para amigos"]],
  ]) {
    const goal = await call("goals_create", { name, icon, start: day(20), end: day(back), in_overview: true });
    for (const [i, item] of items.entries()) {
      const { id } = await call("goals_item_create", goal.id, item, "", { due: day(-3 - i * 6), priority: 1 + (i % 4) });
      if (i < items.length / 2) await call("goals_set_done", goal.id, id, day(), true);
    }
  }
  await open("Metas");
  await shot("metas-1");
  await page.getByText("Correr una media maratón", { exact: true }).last().click();
  await page.getByRole("tab", { name: "Plan y Submetas", exact: true }).click();
  await page.waitForTimeout(1200);
  await shot("metas-2");

  // ── Hábitos ──
  for (const { id } of await call("habits_list")) await call("habits_remove", id);
  const habits = [];
  for (const [name, icon, time] of [["Tomar agua", "💧", ""], ["Meditar 10 minutos", "🧘", "07:00"], ["Leer 20 páginas", "📖", "21:30"], ["Salir a caminar", "🚶", "18:00"], ["Dormir antes de las 11", "🌙", ""]]) {
    habits.push((await call("habits_add", { name, icon, time, in_calendar: Boolean(time) })).id);
  }
  for (let back = 0; back < 100; back++) {
    for (const [i, id] of habits.entries()) if (back ? (back * 7 + i * 3) % 11 > i : i < 3) await call("habits_set_done", day(back), id, true);
  }
  await open("Hábitos");
  await shot("habits-2");
  await go(/^Diaria/);
  await shot("habits-1");

  // ── Mentor ──
  const preconditions = { start: day(), end: day(-55), minutesPerDay: 90, studyDays: [1, 2, 3, 4, 5, 6, 7], pace: "normal", goalIds: [], subjects: ["Programación"], levels: {}, deliverables: "no", freeObjective: "Crear mi primera aplicación web" };
  let plan;
  do {
    plan = await call("mentor_plan_generate", { preconditions, noAi: true });
    await page.waitForTimeout(500);
  } while (plan.loading);
  await call("mentor_plan_keep", { id: plan.planId });
  await open("Mentor");
  await page.getByTestId("mentor-mode-ejecucion").click();
  const visible = (name) => page.getByRole("button", { name }).filter({ visible: true }).first();
  await visible("Ruta interactiva general").click();
  await page.waitForTimeout(1500);
  await shot("mentor-2");
  await visible(/^Hoy/).click();
  await visible("Ocultar barra lateral").click();
  await page.waitForTimeout(1200);
  await shot("mentor-1");

  // ── Reproductor de inglés ──
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByRole("dialog", { name: "Paleta de comandos" }).getByRole("textbox").fill("Reproductor de inglés");
  await page.keyboard.press("Enter");
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialogSync = () => [file]; }, audio);
  await go(/Abrir video o audio/);
  await shot("player-1");
} finally {
  await app.close();
  rmSync(home, { recursive: true, force: true });
}
