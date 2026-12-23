import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter, join } from "node:path";
import { sandboxEnv } from "./helpers";

// The tools are fakes placed first in PATH: a real one would spend the quota of whoever runs the tests.
test.skip(process.platform === "win32", "the fake tools are shell scripts");

test("una herramienta instalada se conecta con un clic, y cada proveedor conserva su clave", async () => {
  const env = sandboxEnv();
  const bin = join(env.NV_E2E_HOME, "fake-bin");
  mkdirSync(bin, { recursive: true });
  const tool = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  tool("agy", `read -r l; echo "$l" >> "${bin}/asked"; echo '{"event":"result","result":{"status":"SUCCESS","response":"OK de prueba"}}'`);
  tool("opencode", `echo '{"type":"error","error":{"data":{"message":"boom"}}}'; exit 1`);
  const keys: string[] = [];
  const server = createServer((q, r) => { keys.push(q.headers.authorization ?? ""); r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ data: [{ id: "modelo-propio" }] })); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu"], env: { ...env, PATH: `${bin}${delimiter}${process.env.PATH}` } });
  try {
    const page = await app.firstWindow();
    const settings = page.getByRole("dialog", { name: "Configuración" });
    await page.getByRole("button", { name: "Configuración", exact: true }).click();
    await settings.getByRole("navigation").getByRole("button", { name: "Inteligencia artificial", exact: true }).click();
    const found = (name: string) => settings.getByTestId("ai-found").filter({ hasText: name });
    const provider = settings.getByRole("combobox").first();

    await provider.selectOption("deepseek");
    await settings.getByLabel("URL del servidor").fill(url);
    await settings.locator('input[type="password"]').fill("sk-propia");
    await settings.getByRole("button", { name: "Buscar modelos" }).click();
    await expect(settings.getByText("1 modelo disponible")).toBeVisible();
    expect(keys).toEqual(["Bearer sk-propia"]);

    await settings.getByRole("button", { name: "Conectar Antigravity" }).click();
    await expect(found("Antigravity")).toContainText("✓ Conectado. Respondió: OK de prueba");
    await expect(found("Antigravity")).toContainText("En uso");
    expect(readFileSync(join(bin, "asked"), "utf-8")).toContain("Responde solo con: OK");

    await settings.getByRole("button", { name: "Conectar OpenCode" }).click();
    await expect(found("OpenCode")).toContainText("OpenCode falló: boom");
    await expect(found("Antigravity")).toContainText("En uso");

    await provider.selectOption("deepseek");
    await expect(settings.getByText("API key (guardada)")).toBeVisible();
    await settings.getByRole("button", { name: "Buscar modelos" }).click();
    await expect.poll(() => keys.length).toBeGreaterThan(1);
    expect(new Set(keys)).toEqual(new Set(["Bearer sk-propia"]));

    await settings.getByRole("button", { name: "Abrir", exact: true }).click();
    await expect(settings).toHaveCount(0);
    await expect(page.getByTestId("launcher-skills")).toHaveAttribute("aria-pressed", "true");
  } finally {
    await app.close();
    server.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
