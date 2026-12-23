import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { rmSync } from "node:fs";
import { sandboxEnv } from "./helpers";

test("la Tienda se abre desde la barra y desde Configuración, busca y abre los módulos", async () => {
  const env = sandboxEnv();
  const app = await electron.launch({ args: [".", "--no-sandbox", "--disable-gpu"], env });
  try {
    const page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await rail.getByRole("button", { name: "Tienda", exact: true }).click();
    const store = page.getByRole("region", { name: "Tienda" });
    await expect(store.getByRole("article")).toHaveCount(9);
    await store.getByRole("searchbox", { name: "Buscar módulos" }).fill("alimentacion");
    await expect(store.getByRole("article")).toHaveCount(1);
    await store.getByRole("button", { name: "Ver ficha de Alimentación", exact: true }).click();
    await expect(store.getByRole("heading", { name: "Qué datos guarda" })).toBeVisible();
    const shot = store.getByRole("img", { name: /^Diario de Alimentación/ });
    await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await store.getByRole("button", { name: "Volver a la Tienda" }).click();
    await store.getByRole("button", { name: /^Disponibles/ }).click();
    await expect(store.getByText("Ningún módulo coincide con lo que buscas.")).toBeVisible();
    await store.getByRole("button", { name: /^Todos/ }).click();
    await store.getByRole("button", { name: "Abrir", exact: true }).click();
    await expect(page.getByTestId("nutrition-module")).toBeVisible();
    await rail.getByRole("button", { name: "Vista General", exact: true }).click();
    await page.getByRole("button", { name: "Configuración", exact: true }).click();
    await page.getByRole("dialog", { name: "Configuración" }).getByRole("button", { name: "Módulos", exact: true }).click();
    await page.getByRole("button", { name: "Abrir la Tienda", exact: true }).click();
    await expect(store).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await app.close();
    rmSync(env.NV_E2E_HOME, { recursive: true, force: true });
  }
});
