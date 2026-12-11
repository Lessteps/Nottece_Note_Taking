import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [output, ...targets] = process.argv.slice(2);
let appDir;
if (output) {
  appDir = resolve(output);
} else {
  mkdirSync("release", { recursive: true });
  appDir = join(mkdtempSync(resolve("release", "delivery-")), "app");
}
const electron = JSON.parse(readFileSync("node_modules/electron/package.json", "utf8")).version;
const run = (...args) => execFileSync(process.execPath, args, { stdio: "inherit" });
run("tools/build-exercise-delivery.mjs", appDir);
run("node_modules/electron-builder/cli.js", "--projectDir", appDir, ...targets,
  "--publish", "never", `--config.electronVersion=${electron}`);
console.log(`Instaladores: ${join(appDir, "release")}\nMódulo: ${join(appDir, "modules")}`);
