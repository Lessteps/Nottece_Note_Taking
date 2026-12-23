// Updates a real packaged copy from a local server, as a user would: it opens the old version, waits for the notice,
// restarts from it and checks that the new version replaced the old one and opened. It also checks that
// an altered download is refused. The copy given is replaced: use a disposable installation.
// Uso: node tools/verify-app-update.mjs <NoteVault.exe | NoteVault-x.AppImage> <carpeta con latest*.yml y el instalador nuevo> <versión nueva>
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { extractFile, uncache } from "@electron/asar";
import { chromium } from "playwright";

const [exe, updates, version] = process.argv.slice(2);
if (!exe || !updates || !version) throw new Error("Uso: verify-app-update.mjs <ejecutable> <carpeta> <versión>");
const windows = process.platform === "win32";
const app = resolve(exe);
const home = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), "nv-app-update-"));
mkdirSync(join(home, "tmp"));
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const until = async (what, seconds, check) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`Se agotó el tiempo: ${what}`);
};

let altered = true;
let served = 0;
const server = createServer((request, response) => {
  const file = join(updates, basename(decodeURIComponent(request.url.split("?")[0])));
  if (!existsSync(file)) return response.writeHead(404).end();
  const bytes = Buffer.from(readFileSync(file));
  if (altered && /\.(exe|AppImage)$/.test(file)) bytes[bytes.length >> 1] ^= 1;
  response.writeHead(200, { "content-length": bytes.length }).end(bytes, () => {
    if (/\.(exe|AppImage)$/.test(file) && !request.headers.range) served += 1;
  });
});
await new Promise((done) => { server.listen(0, "127.0.0.1", done); });

const env = {
  ...process.env, NV_E2E_HOME: home, NV_E2E_UPDATE_URL: `http://127.0.0.1:${server.address().port}`,
  ...(windows ? {} : { XDG_CACHE_HOME: join(home, "cache"), TMPDIR: join(home, "tmp"), APPIMAGE_EXTRACT_AND_RUN: "1" }),
};
let log = "";
async function open(port) {
  const child = spawn(app, ["--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`], { env });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { log += data; });
  const exited = new Promise((done) => { child.once("exit", done); });
  const browser = await until("abrir la app", 60, () => chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null));
  const page = await until("la ventana", 30, () => browser.contexts()[0].pages()[0]);
  return { page, exited, notice: page.getByTestId("app-update") };
}
/** The version now installed, without opening it. */
function installed() {
  if (!windows) return readdirSync(dirname(app)).find((f) => f.endsWith(".AppImage"))?.includes(`-${version}-`) ? version : "";
  try {
    const archive = join(dirname(app), "resources", "app.asar");
    uncache(archive);
    return JSON.parse(extractFile(archive, "package.json").toString()).version;
  } catch {
    return ""; // being replaced
  }
}
const isRunning = () => (windows
  ? spawnSync("tasklist", ["/FI", "IMAGENAME eq NoteVault.exe", "/NH"], { encoding: "utf8" }).stdout.includes("NoteVault.exe")
  : spawnSync("pgrep", ["-f", `${home}/tmp/.*--type=renderer`]).status === 0);
const stop = () => (windows ? spawnSync("taskkill", ["/F", "/T", "/IM", "NoteVault.exe"]) : spawnSync("pkill", ["-f", home]));

try {
  const first = await open(9361);
  await until("la descarga alterada", 60, () => served === 1);
  await sleep(3000);
  if (await first.notice.count()) throw new Error("Se ofreció una descarga alterada.");
  await first.page.evaluate(() => window.nv.invoke("window_close", []));
  await first.exited;
  await sleep(3000);
  if (installed() === version) throw new Error("Se instaló una descarga alterada.");
  console.log("La descarga alterada se rechaza.");

  altered = false;
  const second = await open(9362);
  await second.notice.waitFor({ timeout: 90_000 });
  await second.notice.getByRole("button", { name: "Reiniciar ahora", exact: true }).click();
  await second.exited;
  await until("instalar la versión nueva", 120, () => installed() === version);
  await until("volver a abrirse", 60, isRunning);
  console.log(`Se actualizó a ${version} y volvió a abrirse.`);
} catch (error) {
  console.error(log.split("\n").filter((line) => /updat|install|sha512/i.test(line)).slice(-20).join("\n"));
  throw error;
} finally {
  stop();
  server.close();
}
process.exit(0);
