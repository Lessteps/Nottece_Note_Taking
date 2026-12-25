import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { gunzipSync } from "node:zlib";
import { extractFile, listPackage } from "@electron/asar";

const [archive, modules] = process.argv.slice(2);
if (!archive || !modules) throw new Error("Uso: verify-exercise-installer.mjs <app.asar> <directorio-de-módulos>");
const names = new Set(listPackage(archive).map((file) => file.replaceAll("\\", "/").replace(/^\//, "")));
const main = extractFile(archive, "dist-electron/main.js").toString("utf8");
if (!names.has("dist-electron/dictationWorker.js")) throw new Error("Falta el proceso del dictado por voz.");
/** They come installed: their packages travel inside. */
const INCLUDED = ["notas", "tareas"];
const carried = [...names].filter((file) => file.endsWith(".nvmodule"));
if (carried.length !== INCLUDED.length) throw new Error(`El instalador debe llevar ${INCLUDED.length} paquetes y lleva ${carried.length}.`);
for (const [stem, id, marker] of [
  ["exercise", "ejercicio", "ex_library_list"],
  ["finance", "finanzas", "fin_recurring_run"],
  ["nutrition", "alimentacion", "nutri_water_set"],
  ["projects", "proyectos", "projects_issue_create"],
  ["goals", "metas", "goals_item_promote"],
  ["habits", "habits", "habits_add_subtask"],
  ["notes", "notas", "knowledge_graph"],
  ["tasks", "tareas", "tasks_due_reminders"],
  ["mentor", "mentor", "mentor_plan_route_set"],
  ["player", "player", "en_source_list"],
  ["web", "web", "web_restrictions_save"],
]) {
  const catalog = JSON.parse(extractFile(archive, `dist-electron/${stem}-catalog.json`).toString("utf8"));
  if (catalog.id !== id || !/^[a-f0-9]{64}$/.test(catalog.sha256) || catalog.assetName !== `${id}-${catalog.sha256.slice(0, 16)}.nvmodule`) throw new Error("Catálogo oficial inválido.");
  const bytes = readFileSync(join(modules, catalog.assetName));
  if (bytes.length !== catalog.byteLength || createHash("sha256").update(bytes).digest("hex") !== catalog.sha256) {
    throw new Error("El paquete no coincide con el catálogo del instalador.");
  }
  const inside = `dist-electron/included/${catalog.assetName}`;
  // extractFile splits the folders with the separator of the system.
  if (names.has(inside) !== INCLUDED.includes(id) || (names.has(inside) && !extractFile(archive, normalize(inside)).equals(bytes))) {
    throw new Error(`El paquete de ${id} no está donde debe en el instalador.`);
  }
  const payload = JSON.parse(gunzipSync(bytes, { maxOutputLength: 96 * 1024 * 1024 }).toString("utf8"));
  const leaked = Object.keys(payload.files).filter((file) => names.has(`dist/${file}`));
  if (leaked.length || [...names].some((file) => /workout-guide/.test(file))) {
    throw new Error(`El ASAR base contiene recursos de módulos: ${leaked.slice(0, 5).join(", ")}`);
  }
  if (main.includes(marker) || !payload.backend.includes(marker)) {
    throw new Error("El backend no quedó exclusivamente en el módulo.");
  }
  console.log(`Paquete separado: ${catalog.assetName} (${Object.keys(payload.files).length} archivos).`);
}
console.log(`ASAR verificado: ${archive}`);
