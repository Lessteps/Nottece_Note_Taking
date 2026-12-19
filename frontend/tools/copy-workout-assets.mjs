// Copia los 906 PNGs de @bryllim/workout-guide a public/ para servirlos
// en local (offline, respeta el CSP img-src 'self'). Idempotente: omite la
// copia si la versión instalada coincide con public/workout-guide-assets/.version.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, "..", "node_modules", "@bryllim", "workout-guide");
const pkgJsonPath = join(pkgDir, "package.json");
const src = join(pkgDir, "assets");
const dest = join(here, "..", "public", "workout-guide-assets");
const stampPath = join(dest, ".version");

if (!existsSync(src)) {
  console.warn("[workout-assets] paquete no instalado, omito copia");
  process.exit(0);
}

let version = "unknown";
try {
  version = String(JSON.parse(readFileSync(pkgJsonPath, "utf-8")).version ?? "unknown");
} catch {
  // fall back to copying when package.json cannot be read
}

const hasSubdir =
  existsSync(dest) &&
  readdirSync(dest, { withFileTypes: true }).some((entry) => entry.isDirectory());

if (hasSubdir && existsSync(stampPath)) {
  const stamped = readFileSync(stampPath, "utf-8").trim();
  if (stamped === version && version !== "unknown") {
    console.log(`[workout-assets] al día (v${version}), omito copia`);
    process.exit(0);
  }
}

mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
writeFileSync(stampPath, `${version}\n`, "utf-8");
console.log(`[workout-assets] copiados a public/workout-guide-assets (v${version})`);
