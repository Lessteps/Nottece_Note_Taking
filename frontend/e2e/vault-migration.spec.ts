import { expect, test } from "@playwright/test";
import { _electron as electron } from "playwright";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");

test("al abrir la bóveda se muestran las rutas que la migración conservó", async () => {
  const env = sandboxEnv();
  const home = env.NV_E2E_HOME;
  const vault = join(home, "NoteVault");
  const relative = ".notevault/.notevault/tareas/curso.md";
  const active = join(vault, ".notevault", "tareas", "curso.md");
  const previous = join(vault, relative);
  const start = () => electron.launch({
    cwd: frontend,
    args: [".", "--no-sandbox", "--disable-gpu", `--user-data-dir=${join(home, "chromium")}`],
    env,
  });
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    for (const [file, content] of [[active, "versión activa"], [previous, "versión anterior"]] as const) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    app = await start();
    const page = await app.firstWindow();
    const notice = page.getByText("Conflictos de migración de la bóveda");
    await expect(notice).toBeVisible();
    await notice.click();
    await expect(page.getByText(relative, { exact: true })).toBeVisible();
    expect(readFileSync(active, "utf-8")).toBe("versión activa");
    expect(readFileSync(previous, "utf-8")).toBe("versión anterior");
  } finally {
    try { await app?.close(); } finally { rmSync(home, { recursive: true, force: true }); }
  }
});
