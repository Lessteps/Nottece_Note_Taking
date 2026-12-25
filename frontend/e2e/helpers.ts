import { expect, type Locator, type Page } from "@playwright/test";
import type { ElectronApplication } from "playwright";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** HOME aislado para E2E: solo NV_E2E_HOME (lo lee appConfig).
 *  No tocar HOME/USERPROFILE/APPDATA: rompen el loader de Playwright/Chromium. */
export function sandboxEnv() {
  const home = mkdtempSync(join(tmpdir(), "nv-e2e-home-"));
  return { ...process.env, NV_E2E_HOME: home } as Record<string, string> & { NV_E2E_HOME: string };
}

/** The Store opens from the strip on the right. */
export const storeButton = (page: Page): Locator =>
  page.getByRole("complementary", { name: "Acceso panel lateral" }).getByRole("button", { name: "Tienda", exact: true });

/** Opens the command palette and checks whether it offers to go to a module, then closes it. */
export async function expectPaletteGoTo(page: Page, label: string, offered: boolean) {
  const palette = page.getByRole("dialog", { name: "Paleta de comandos" });
  const goTo = (name: string) => palette.getByRole("button", { name: new RegExp(`^ir a\\s*${name}$`, "i") });
  await page.keyboard.press("ControlOrMeta+Shift+P");
  // The list fills after the palette opens: an entry that is always there shows it is ready.
  await expect(goTo("Vista General")).toBeVisible();
  await palette.getByRole("textbox").fill(label);
  await expect(goTo(label)).toHaveCount(offered ? 1 : 0);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
}

/** «Desinstalar» on a store card of a module that has data in the vault: it asks, and this keeps the data. */
export async function uninstallKeepingData(card: Locator): Promise<void> {
  await card.getByRole("button", { name: "Desinstalar", exact: true }).click();
  const dialog = card.page().getByRole("dialog", { name: /^Desinstalar / });
  await expect(dialog.getByRole("radio", { name: /^Conservar mis datos/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Desinstalar", exact: true }).click();
}

/** Installs again a module that comes with the app: its package is inside, so it needs no file and no connection. */
export async function installIncluded(page: Page, name: string): Promise<void> {
  await storeButton(page).click();
  const card = page.getByRole("article", { name, exact: true });
  await card.getByRole("button", { name: "Instalar", exact: true }).click();
  await expect(card.getByText("Activo", { exact: true })).toBeVisible();
}

/** Installs a module from the package of the modular build, as a person does with an official file. */
export async function installOfficial(app: ElectronApplication, page: Page, name: string, catalog: string): Promise<void> {
  const delivery = process.env.NV_EXERCISE_DELIVERY_DIR!;
  const { assetName } = JSON.parse(readFileSync(join(delivery, "dist-electron", `${catalog}-catalog.json`), "utf8")) as { assetName: string };
  await storeButton(page).click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
  }, resolve(delivery, "modules", assetName));
  const card = page.getByRole("article", { name, exact: true });
  await card.getByRole("button", { name: "Importar archivo oficial", exact: true }).click();
  await expect(card.getByText("Activo", { exact: true })).toBeVisible();
}
