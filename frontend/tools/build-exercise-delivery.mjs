// Builds a matched base application and separate official Exercise payload.
// Run from frontend; the destination must not already exist.
import { builtinModules } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { useHost } from "./module-host.mjs";

if (!process.argv[2]) throw new Error("Uso: npm run build:delivery -- <directorio-nuevo>");
const root = resolve(process.argv[2]);
mkdirSync(root);
process.env.NV_DELIVERY_ROOT = root;
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const npmManifest = readJson("package.json");
const dist = join(root, "dist");
const pack = join(root, "modules");
const electron = join(root, "dist-electron");
for (const cfg of ["tsconfig.app.json", "tsconfig.node.json", "tsconfig.e2e.json"]) {
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit", "-p", cfg], { stdio: "inherit" });
}
await build();

const manifestFile = join(dist, ".vite", "manifest.json");
const manifest = readJson(manifestFile);
const features = [
  { id: "ejercicio", entries: ["exercise/ExerciseModule", "exercise/HomeWorkout", "exercise/ExerciseCoachAssistant"], provider: "exercise", marker: "ex_library_list" },
  { id: "finanzas", entries: ["finance/FinanceModule", "finance/HomeFinance", "finance/FinanceCoachAssistant"], provider: "finance", marker: "fin_recurring_run" },
  { id: "alimentacion", entries: ["nutrition/NutritionModule", "nutrition/HomeNutrition", "nutrition/NutritionCoachAssistant"], provider: "nutrition", marker: "nutri_water_set" },
  { id: "proyectos", entries: ["projects/ProjectsModule", "projects/HomeProjects"], provider: "projects", marker: "projects_issue_create" },
  { id: "metas", entries: ["goals/GoalsModule"], provider: "goals", marker: "goals_item_promote" },
  { id: "habits", entries: ["habits/HabitsModule"], provider: "habits", marker: "habits_add_subtask" },
  { id: "notas", entries: ["notes/Explorer"], provider: "notes", marker: "knowledge_graph", included: true, plugins: [useHost()] },
  { id: "tareas", entries: ["tasks/TasksModule"], provider: "tasks", marker: "tasks_due_reminders", included: true },
  { id: "mentor", entries: ["mentor/MentorModule", "mentor/MentorAssistant", "mentor/PomodoroAssessmentModal", "TopBarPomodoro"], provider: "mentor", marker: "mentor_plan_route_set", plugins: [useHost()] },
  { id: "player", entries: ["english/EnglishPlayer", "english/MiniPlayer", "english/SourcesPanel", "english/RecordingsPanel"], provider: "player", marker: "en_source_list" },
  { id: "web", entries: ["web/WebModule", "web/WebRail"], provider: "web", marker: "web_restrictions_save" },
].map((feature) => ({ ...feature, roots: new Set(feature.entries.map((entry) => `src/components/${entry}.tsx`)) }));
function closure(roots, omit = new Set(), shared = new Set()) {
  const seen = new Set();
  const files = new Set();
  function walk(key) {
    if (seen.has(key) || omit.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`Entrada desconocida en el manifiesto: ${key}`);
    if (shared.has(chunk.file)) return;
    for (const file of [chunk.file, ...chunk.css ?? [], ...chunk.assets ?? []]) files.add(file);
    for (const dep of [...chunk.imports ?? [], ...chunk.dynamicImports ?? []]) walk(dep);
  }
  for (const root of roots) walk(root);
  return files;
}
const roots = new Set(features.flatMap(({ roots }) => [...roots]));
// Neutral utilities may be shared between independently installed modules.
const sharedChunks = new Set(["exportCsv", "Attachments", "RepeatPicker", "SubmetaTable", "ModuleHeader", "exerciseSchedules", "exerciseScheduler", "StatTile", "projects", "IssueBits", "goalLook", "ModuleAssistant", "moduleChat", "AssistantHeader"]);
const core = closure(Object.keys(manifest).filter((key) => manifest[key].isEntry || sharedChunks.has(manifest[key].name)), roots);
const removed = new Set();
const catalogImages = join(dist, "workout-guide-assets");
const baseMain = readFileSync(join(electron, "main.js"), "utf8");
const packages = [];
mkdirSync(pack);
for (const { id, provider, marker, roots, plugins, included } of features) {
  const separate = [...closure(roots, new Set(), core)].filter((file) => !core.has(file)).sort();
  for (const key of roots) {
    if (!separate.includes(manifest[key].file)) throw new Error(`${key} todavía es alcanzable desde el núcleo.`);
  }
  const files = {};
  for (const file of separate) {
    if (removed.has(file)) throw new Error(`Dos módulos comparten ${file}; muévelo al núcleo antes de distribuir.`);
    files[file] = readFileSync(join(dist, file)).toString("base64");
    removed.add(file);
  }
  if (id === "ejercicio") {
    const sourceImages = join("node_modules", "@bryllim", "workout-guide", "assets");
    for (const slug of readdirSync(sourceImages).sort()) {
      if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`Ruta inesperada de imágenes: ${slug}`);
      for (const frame of [1, 2, 3]) {
        const rel = `${slug}/frame-${frame}.png`;
        files[`workout-guide-assets/${rel}`] = readFileSync(join(sourceImages, rel)).toString("base64");
      }
    }
    if (!files["workout-guide-assets/bench-press/frame-1.png"]) throw new Error("Faltan las imágenes de Ejercicio.");
  }
  const output = await build({
    configFile: false,
    plugins,
    build: {
      write: false,
      lib: { entry: resolve(`src/api/${provider}Provider.ts`), formats: ["es"], fileName: () => `${provider}-main.mjs` },
      rollupOptions: {
        external: (id) => id === "electron" || id.startsWith("node:") || builtinModules.includes(id),
        // The app imports the package from memory, where there is no `require`: this is the one of the app, which knows electron.
        output: { codeSplitting: false, banner: 'import { createRequire as __createRequire } from "node:module";\nconst require = __createRequire(process.execPath);' },
      },
    },
  });
  const [chunk, extra] = (Array.isArray(output) ? output[0] : output).output;
  if (extra || chunk?.type !== "chunk" || baseMain.includes(marker) || !chunk.code.includes(marker)) {
    throw new Error(`El backend de ${id} no quedó exclusivamente en el módulo.`);
  }
  // The npm package of the same name only knows where the program is: inside a module it hides the real one.
  if (chunk.code.includes("Electron failed to install correctly")) throw new Error(`El módulo ${id} lleva dentro el paquete npm de Electron.`);
  const bytes = gzipSync(JSON.stringify({ format: 1, backend: chunk.code, files }));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const assetName = `${id}-${sha256.slice(0, 16)}.nvmodule`;
  writeFileSync(join(pack, assetName), bytes);
  if (included) {
    mkdirSync(join(electron, "included"), { recursive: true });
    writeFileSync(join(electron, "included", assetName), bytes);
  }
  writeFileSync(join(electron, `${provider}-catalog.json`), JSON.stringify({
    id, assetName, releaseTag: `v${npmManifest.version}`, byteLength: bytes.length, sha256,
  }));
  packages.push({ assetName, sha256, size: bytes.length });
}
for (const file of removed) rmSync(join(dist, file));
rmSync(catalogImages, { recursive: true, force: true });
rmSync(join(dist, ".vite"), { recursive: true });
copyFileSync("public/icon.ico", join(root, "icon.ico"));
// Electron Builder only accepts PNG/SVG/ICNS input for Linux. The ICO
// already contains a 256px PNG, so no OS-specific converter is needed.
const icon = readFileSync("public/icon.ico");
const frames = Array.from({ length: icon.readUInt16LE(4) }, (_, i) => 6 + i * 16);
const large = frames.find((entry) => icon[entry] === 0 && icon[entry + 1] === 0);
if (large === undefined) throw new Error("Falta el icono PNG de 256 px.");
const offset = icon.readUInt32LE(large + 12);
const png = icon.subarray(offset, offset + icon.readUInt32LE(large + 8));
if (!png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) throw new Error("El icono grande no es PNG.");
writeFileSync(join(root, "icon.png"), png);
// The .deb takes the page of the project from `repository`, and cannot be built without it.
const { name, version, productName, description, author, license, repository, main, type } = npmManifest;
const { build: config } = npmManifest;
writeFileSync(join(root, "package.json"), JSON.stringify({
  name, version, productName, description, author, license, repository, main, type,
  build: { ...config, npmRebuild: false, win: { ...config.win, icon: "icon.ico" }, linux: { ...config.linux, icon: "icon.png" } },
}));
if (existsSync(catalogImages) || [...removed].some((file) => existsSync(join(dist, file)))) throw new Error("El build base contiene archivos de módulos.");
console.log(`Base: ${root}`);
for (const { assetName, sha256, size } of packages) {
  console.log(`Paquete: ${join(pack, assetName)} (${size} bytes, SHA-256 ${sha256})`);
}
