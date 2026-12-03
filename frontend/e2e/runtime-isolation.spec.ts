import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";
import type { RunResult } from "../src/core/codeDebugger";

const HERE = dirname(fileURLToPath(import.meta.url));

test("NV-G-004 el perfil de Electron y sus sesiones quedan dentro del sandbox E2E", async () => {
  const env = sandboxEnv();
  // También protege la ejecución RED, antes de que main redirija el perfil.
  env.XDG_CONFIG_HOME = join(env.NV_E2E_HOME, "config");
  const app = await electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    cwd: join(HERE, ".."),
    env,
  });
  try {
    const paths = await app.evaluate(({ app }) => ({
      userData: app.getPath("userData"),
      sessionData: app.getPath("sessionData"),
    }));
    const profile = join(env.NV_E2E_HOME, "electron");
    expect(paths.userData).toBe(profile);
    expect(paths.sessionData).toBe(profile);
  } finally {
    await app.close();
  }
});

test("NV-G-005 el runtime incluido en Electron ejecuta TypeScript con enums", async () => {
  const app = await electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    cwd: join(HERE, ".."),
    // Playwright forces ANSI colors in workers; the application's console is plain text.
    env: { ...sandboxEnv(), FORCE_COLOR: "0" },
  });
  try {
    const win = await app.firstWindow();
    await win.locator('nav[aria-label="Módulos"]').waitFor();
    const result = await win.evaluate(() => {
      const nv = (window as unknown as { nv: { invoke: (method: string, args: unknown[]) => Promise<RunResult> } }).nv;
      return nv.invoke("code_run", ["typescript", "enum Color { Red, Green }\nconst n: number = Color.Green + 41;\nconsole.log(n);", ""]);
    });
    expect(result.ok, result.stderr).toBe(true);

    expect(result.stdout.trim()).toBe("42");
    expect(result.exit_code).toBe(0);
    expect(result.timed_out).toBe(false);
    await test.info().attach("embedded-runtime", {
      body: JSON.stringify(await app.evaluate(() => process.versions), null, 2),
      contentType: "application/json",
    });
  } finally {
    await app.close();
  }
});
