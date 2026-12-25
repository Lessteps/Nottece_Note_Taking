// Takes the screenshots of the store's module pages, with the real app and made-up data.
// Usage: npm run build && node tools/store-screenshots.mjs [output folder]   (default: public/store)
// It runs in its own temporary profile: your vault is not touched.
// The ones of the dictation need its real files: NV_DICTATION_FILES, as in e2e/dictation.spec.ts. Without it they are skipped.
import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

// The browser: a week of use, with a limit about to run out.
const web = join(vault, ".notevault", "web");
const dated = (folder, back, data) => {
  const [year, month] = day(back).split("-");
  mkdirSync(join(web, folder, year, month), { recursive: true });
  writeFileSync(join(web, folder, year, month, `${day(back)}.json`), JSON.stringify(data));
};
[[1500, 1320, 540, 300], [2400, 900, 700, 0], [1100, 1900, 0, 420], [3000, 600, 900, 0], [1700, 1500, 360, 240], [900, 2100, 480, 0], [2200, 700, 0, 600]].forEach(([videos, wiki, code, mail], back) =>
  dated("uso", back, { "youtube.com": videos, "es.wikipedia.org": wiki, "developer.mozilla.org": code, "correo.example": mail }));
writeFileSync(join(web, "restricciones.json"), JSON.stringify({
  enabled: true, mode: "blocklist", blocked_domains: ["tiktok.com", "instagram.com"], blocked_patterns: ["youtube.com/shorts"],
  allowed_domains: [], daily_limits: { "youtube.com": 30, "correo.example": 20 }, confirm_to_relax: true,
}));
const RECIPE = `<!doctype html><title>Pan casero en cuatro pasos</title><style>
  body{margin:0;font:17px/1.65 Georgia,serif;color:#2b2622;background:#fbf7f0}
  header{padding:46px 8% 34px;background:linear-gradient(120deg,#e7b46a,#c9793a);color:#fff}
  h1{margin:0;font-size:40px;line-height:1.15}header p{margin:10px 0 0;font:15px system-ui}
  main{display:grid;grid-template-columns:2fr 1fr;gap:40px;padding:30px 8%}h2{font-size:23px;margin:0 0 8px}
  aside{background:#fff;border-radius:14px;padding:18px 22px;font:15px/1.8 system-ui;align-self:start}ol,ul{margin:0;padding-left:20px}li{margin-bottom:8px}
</style><header><h1>Pan casero en cuatro pasos</h1><p>3 horas · 1 hogaza · Fácil</p></header>
<main><section><h2>Preparación</h2><ol><li>Mezcla la harina con la sal y la levadura, y agrega el agua tibia poco a poco.</li>
<li>Amasa diez minutos, hasta que la masa quede lisa y se despegue de las manos.</li><li>Déjala reposar tapada dos horas, o hasta que doble su tamaño.</li>
<li>Hornea 35 minutos a 220 °C. Está lista cuando suena hueca por debajo.</li></ol></section>
<aside><h2>Ingredientes</h2><ul><li>500 g de harina</li><li>330 ml de agua</li><li>10 g de sal</li><li>5 g de levadura</li></ul></aside></main>`;

const dictation = process.env.NV_DICTATION_FILES;
if (dictation) {
  mkdirSync(join(home, ".notevault"), { recursive: true });
  symlinkSync(resolve(dictation), join(home, ".notevault", "dictation"), "junction");
}

const app = await electron.launch({
  args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--use-fake-device-for-media-stream"],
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
    // Electron's own picture: the one of Playwright lays out the page of the browser at the width of the window.
    const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString("base64"));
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
  const project = await call("projects_create", { name: "Lanzamiento de la tienda", key: "LAN", icon: "🚀", template: "marketing", cycle_weeks: 2, status: "En curso" });
  const me = await call("projects_me_save", "Laura Gil");
  await call("projects_person_save", project.id, me);
  const [ana, leo] = [await call("projects_person_save", project.id, { name: "Ana Ruiz" }), await call("projects_person_save", project.id, { name: "Leo Paz" })];
  const { cycles } = await call("projects_get", project.id);
  await call("projects_cycle_update", project.id, cycles[0].id, { goal: "Abrir la tienda con la campaña lista" });
  const made = {};
  for (const [title, status, assignee, cycle, more] of [
    ["Definir el público", "Publicado", me, 0, {}], ["Sesión de fotos", "Por aprobar", ana, 0, { due: day(-1), priority: 3 }],
    ["Página de inicio", "En producción", leo, 0, { due: day(), priority: 4 }], ["Anuncio para redes", "En producción", ana, 0, { priority: 3, waits: "Sesión de fotos" }],
    ["Correo de bienvenida", "Ideas", me, 0, { waits: "Página de inicio" }], ["Textos de los productos", "Ideas", me, 0, { due: day(-3), estimate_min: 180 }],
    ["Vídeo de presentación", "Ideas", leo, 1, { priority: 3 }], ["Encuesta a los primeros clientes", "Ideas", me, 1, {}],
    ["Programa de referidos", "Ideas", null, null, { priority: 3 }], ["Catálogo en PDF", "Ideas", null, null, {}],
  ]) {
    const { waits, ...fields } = more;
    made[title] = await call("projects_issue_create", project.id, { title, status, ...fields, assignee: assignee?.id ?? "", cycle: cycle === null ? "" : cycles[cycle].id, blocked_by: waits ? [made[waits].id] : [] });
  }
  const home = await call("projects_create", { name: "Mudanza", key: "MUD", icon: "📦", status: "En curso" });
  await call("projects_issue_create", home.id, { title: "Pedir tres presupuestos", priority: 3, due: day(1) });
  await call("projects_issue_create", home.id, { title: "Firmar el contrato", priority: 4, due: day() });
  await open("Proyectos");
  await page.getByRole("button", { name: "Mi trabajo", exact: true }).click();
  await page.waitForTimeout(1200);
  await shot("proyectos-3");
  await go(/Lanzamiento de la tienda/);
  await page.getByRole("tab", { name: "Planificar" }).click();
  await page.waitForTimeout(1200);
  await shot("proyectos-2");
  await page.getByRole("tab", { name: "Tablero" }).click();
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

  // ── Notas ──
  const trip = {
    "Viaje a Lisboa": "Cinco días en primavera. #viaje\n\n## Plan\n\n| Día | Plan |\n| --- | --- |\n| Lunes | [[Barrios de Lisboa]] |\n| Martes | [[Museos]] |\n| Miércoles | Sintra en tren |\n\n## Antes de salir\n\n- [x] Reservar el [[Alojamiento]]\n- [ ] Revisar el [[Presupuesto del viaje]]\n- [ ] Terminar la [[Maleta]]\n\n> [!tip] Tranvía 28\n> Mejor a primera hora: después de las diez hay fila.\n",
    "Barrios de Lisboa": "Alfama, Baixa, Chiado y Belém. Comer en el [[Mercado da Ribeira]].\n", Museos: "El del Azulejo está cerca de Alfama: [[Barrios de Lisboa]].\n",
    Alojamiento: "Cerca del metro. Sale en el [[Presupuesto del viaje]].\n", "Presupuesto del viaje": "Vuelos, [[Alojamiento]] y comidas en el [[Mercado da Ribeira]].\n",
    Maleta: "Ropa cómoda y calzado para las cuestas de los [[Barrios de Lisboa]].\n", "Mercado da Ribeira": "Abre todos los días.\n",
  };
  await call("create_folder", "Viajes", "");
  for (const [title, text] of Object.entries(trip)) await call("write_note", (await call("create_note", title, "Viajes")).path, `# ${title}\n\n${text}`);
  await open("Notas");
  await page.getByRole("button", { name: "Recargar" }).click();
  await page.getByText("Viajes", { exact: true }).click();
  await page.getByText("Viaje a Lisboa", { exact: true }).first().click();
  await page.waitForTimeout(1500);
  await shot("notas-1");
  await go("Grafo");
  const subject = page.getByRole("combobox", { name: "Materia" });
  await subject.selectOption("general");
  await page.getByRole("button", { name: "Ampliar", exact: true }).click();
  await page.waitForTimeout(3000);
  await shot("notas-2");
  await page.keyboard.press("Escape");

  // ── Tareas ──
  for (const [name, back, status, priority, subject, due_time, repeat] of [
    ["Entregar el informe", 1, "En progreso", 3, "Trabajo", "", ""], ["Pagar la luz", 0, "Sin empezar", 3, "Casa", "18:00", ""],
    ["Llamar al dentista", 0, "Completado", 1, "Salud", "", ""], ["Estudiar el capítulo 4", -1, "Sin empezar", 2, "Biología", "16:00", ""],
    ["Regar las plantas", -2, "Sin empezar", 1, "Casa", "", "weekly"], ["Comprar el regalo de Ana", -3, "Sin empezar", 2, "Casa", "", ""],
    ["Reservar el viaje", -6, "Bloqueado", 2, "Viaje", "", ""], ["Renovar el pasaporte", -9, "Sin empezar", 3, "Viaje", "09:30", ""],
  ]) await call("tasks_create", { name, due: day(back), status, priority, subject, due_time, repeat });
  await open("Tareas");
  await shot("tareas-1");
  await go(/^Calendario Por fecha/);
  await shot("tareas-2");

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

  // ── Navegador Web ──
  await app.evaluate(({ session }, html) => {
    session.fromPartition("persist:nvweb").protocol.handle("https", () => new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
  }, RECIPE);
  await page.evaluate(() => {
    localStorage.setItem("nv.webPages.open", "1");
    localStorage.setItem("nv.webPages", JSON.stringify({ activeId: "a", pages: [
      { id: "a", url: "https://recetas.example/pan-casero", title: "Pan casero en cuatro pasos" },
      { id: "b", url: "https://es.wikipedia.org/wiki/Levadura", title: "Levadura - Wikipedia" },
      { id: "c", url: "https://developer.mozilla.org/es/", title: "MDN Web Docs" },
    ] }));
  });
  await page.reload();
  await rail.waitFor();
  const strip = page.getByRole("complementary", { name: "Acceso panel lateral" });
  await strip.getByRole("button", { name: "Navegador Web" }).click();
  await page.getByRole("button", { name: "Guardar en marcadores" }).click();
  await page.waitForTimeout(6000); // the notices go away
  await shot("web-1");
  await page.getByRole("tab", { name: "Tiempo", exact: true }).click();
  await page.waitForTimeout(800);
  await shot("web-2");
  await page.getByRole("tab", { name: "Restricciones", exact: true }).click();
  await page.waitForTimeout(800);
  await shot("web-3");

  // ── Dictado por voz ──
  if (dictation) {
    writeFileSync(join(vault, "Semana.md"), "# Semana\n\n- [x] Pedir turno con el dentista\n- [ ] Comprar el regalo de Ana\n- [ ] Revisar el presupuesto del viaje\n\n## Ideas para la cena del sábado\n\nPan casero, ensalada tibia y la tarta de manzana de siempre.\n");
    await open("Notas");
    await page.getByText("Semana", { exact: true }).first().click();
    await page.getByRole("button", { name: "Asistente IA", exact: true }).first().click();
    await page.getByRole("button", { name: "Ahora no", exact: true }).click();
    await page.getByRole("textbox", { name: "Pregunta al asistente" }).fill("Gasté quince mil en el súper, mañana entreno a las siete y el viernes pago la luz.");
    await page.getByRole("button", { name: "Dictar por voz" }).click();
    await page.waitForTimeout(3000);
    await shot("dictado-1");
    await page.getByRole("button", { name: "Terminar de dictar" }).click();
    await page.getByRole("button", { name: "Dictar por voz" }).waitFor({ timeout: 90_000 });
    await page.getByRole("button", { name: "Cerrar", exact: true }).last().click();
    await strip.getByRole("button", { name: "Tienda", exact: true }).click();
    await page.getByRole("button", { name: "Ver ficha de Dictado por voz" }).click();
    await page.getByRole("region", { name: "Modelos de voz" }).waitFor();
    await page.waitForTimeout(6000); // the notice that nothing was heard goes away
    await shot("dictado-2");
  }
} finally {
  await app.close();
  rmSync(home, { recursive: true, force: true });
}
