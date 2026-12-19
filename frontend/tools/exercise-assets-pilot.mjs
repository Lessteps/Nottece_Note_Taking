// Packaging experiment only: normal NoteVault releases are unchanged.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const assetsDir = "workout-guide-assets";
const manifestName = "exercise-assets.json";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function inventory(root, dir = root) {
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    .flatMap((entry) => {
      const file = join(dir, entry.name);
      if (entry.isDirectory()) return inventory(root, file);
      if (!entry.isFile()) throw new Error(`Entrada no admitida: ${file}`);
      const bytes = readFileSync(file);
      return [{ path: relative(root, file).replaceAll("\\", "/"), size: bytes.length, sha256: hash(bytes) }];
    });
}

function verify(baseDist, output) {
  if (existsSync(join(baseDist, assetsDir))) throw new Error("Las imágenes siguen en el dist base.");
  const expected = JSON.parse(readFileSync(join(output, manifestName), "utf8"));
  const actual = inventory(join(output, assetsDir));
  if (expected.version !== 1 || !actual.length || JSON.stringify(actual) !== JSON.stringify(expected.files)) {
    throw new Error("El paquete separado no pasa la comprobación de integridad.");
  }
  console.log(`Paquete separado: ${actual.length} archivos, ${actual.reduce((total, entry) => total + entry.size, 0)} bytes.`);
}

const [command, baseDist, output, source] = process.argv.slice(2);
if (!baseDist || !output || !["stage", "verify"].includes(command) || (command === "stage" && !source)) {
  throw new Error("Uso: stage <dist-base> <salida> <imágenes-originales> | verify <dist-base> <salida>");
}
if (command === "stage") {
  if (existsSync(join(baseDist, assetsDir))) throw new Error("Usa un build de prueba sin las imágenes; no se modifica dist.");
  const files = inventory(source);
  if (!files.length || files.some((entry) => !/^[a-z0-9-]+\/frame-[123]\.png$/.test(entry.path))) {
    throw new Error("Se esperaban únicamente las imágenes del catálogo de Ejercicio.");
  }
  mkdirSync(output); // Output must be new; never overwrite an existing package.
  cpSync(source, join(output, assetsDir), { recursive: true, errorOnExist: true, force: false });
  writeFileSync(join(output, manifestName), `${JSON.stringify({ version: 1, files }, null, 2)}\n`, { flag: "wx" });
}
verify(baseDist, output);
