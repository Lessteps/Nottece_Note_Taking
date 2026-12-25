import { test, expect, type Page } from "@playwright/test";
import { contrastCheck, openLight } from "./contrast";

// The other contrast tests go to known screens. This one presses every button, to read the dialogs, menus and forms they
// open. It takes minutes, so CI does not run it: run it by hand after changing colors.
test.describe.configure({ mode: "parallel" });

/** They leave the app, delete the data the next steps need, or start something slow. */
const SKIP = /^plan$|^tienda$|elegir plan|^áreas$|^proyectos$|eliminar|terminar|archivar|borrar|quitar|desinstalar|cambiar tema|cambiar de vault|minimizar|maximizar|restaurar|cerrar|salir|recargar|navegador|abrir carpeta|pantalla completa|captura/i;
/** The same on every module: pressed only on the first one. */
const SHARED = /personal hub|^configuración$|^asistente ia$|^mentor$|^skills$|notevault|barra lateral|en vault|nueva pestaña|panel|atrás|adelante/i;

async function pressEverything(page: Page, name: string, limit: number) {
  const { check, seen, failures } = contrastCheck(page);
  const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
  const dialogs = page.getByRole("dialog").filter({ visible: true });
  const pressed = new Map<string, number>();
  /** The days and the amounts are the same button. */
  const key = (label: string) => label.replace(/\d+/g, "#");
  const opened = new Set<string>();
  const close = async () => {
    for (let i = 0; i < 4 && (await dialogs.count()); i++) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(80);
      if (!(await dialogs.count())) return;
      await dialogs.last().getByRole("button", { name: /^(cerrar|cancelar|ahora no)/i }).first().click({ timeout: 300 }).catch(() => undefined);
    }
  };
  const start = performance.now();
  const late = () => performance.now() - start > limit;
  const press = async (where: string, back: () => Promise<void>) => {
    for (let misses = 0; misses < 15 && !late();) {
      await close(); // One that loads late may open after the previous step.
      const labels = await page.locator("button:visible").evaluateAll((all) => all.map((b) =>
        (b as HTMLButtonElement).disabled || b.closest("nav, [role=tablist], [role=banner], header.nv-titlebar") ? "" : (b.getAttribute("aria-label") || b.textContent || b.getAttribute("title") || "").trim().slice(0, 60)));
      const next = (times: number) => labels.findIndex((l) => l && !SKIP.test(l) && (name === "Vista General" || !SHARED.test(l)) && (pressed.get(key(l)) ?? 0) === times);
      // A second time too: one that switches the view leads back to the buttons that were left behind.
      const i = next(0) >= 0 ? next(0) : next(1);
      if (i < 0) return;
      pressed.set(key(labels[i]!), (pressed.get(key(labels[i]!)) ?? 0) + 1);
      if (!(await page.locator("button:visible").nth(i).click({ timeout: 400 }).then(() => true, () => false))) { misses++; continue; }
      misses = 0;
      await check(`${where} › ${labels[i]}`);
      if (await dialogs.count()) {
        opened.add(labels[i]!);
        const tabs = dialogs.last().locator("[role=tab], nav button");
        for (let t = 0; t < Math.min(await tabs.count(), 14); t++) {
          await tabs.nth(t).click({ timeout: 300 }).catch(() => undefined);
          await check(`${where} › ${labels[i]} › ${t}`);
        }
        await close();
      } else await page.keyboard.press("Escape");
      await back();
    }
  };
  const home = async () => { await rail.getByRole("button", { name, exact: true }).click({ timeout: 2000 }).catch(() => undefined); };
  await home();
  await page.waitForTimeout(600);
  const items = page.locator('aside nav:not([aria-label="Módulos"]) button').filter({ visible: true });
  await press(name, home);
  for (let i = 0; i < Math.min(await items.count(), 14) && !late(); i++) {
    const go = async () => { await home(); await items.nth(i).click({ timeout: 400 }).catch(() => undefined); await page.waitForTimeout(60); };
    await go();
    await press(`${name} › ${i}`, go);
  }
  if (process.env.NV_CONTRAST_LOG) console.log(name, "screens", seen.size, "dialogs", opened.size, "late", late(), JSON.stringify([...opened]), "\n" + failures().join("\n"));
  return { opened, failures: failures() };
}

for (const name of ["Vista General", "Calendario", "Hábitos", "Ejercicio", "Alimentación", "Proyectos", "Metas", "Finanzas", "Notas", "Tareas", "Mentor"]) {
  test(`en el tema claro se leen los diálogos de ${name}`, async () => {
    test.setTimeout(120_000);
    const { app, page } = await openLight();
    try {
      await app.evaluate(({ dialog, shell }) => {
        dialog.showOpenDialog = (async () => ({ canceled: true, filePaths: [] })) as typeof dialog.showOpenDialog;
        dialog.showSaveDialog = (async () => ({ canceled: true, filePath: "" })) as typeof dialog.showSaveDialog;
        // These two stop the whole app until someone answers.
        dialog.showOpenDialogSync = (() => undefined) as typeof dialog.showOpenDialogSync;
        dialog.showSaveDialogSync = (() => "") as typeof dialog.showSaveDialogSync;
        shell.openExternal = async () => undefined;
        shell.openPath = async () => "";
        shell.showItemInFolder = () => undefined;
      });
      const result = await pressEverything(page, name, 50_000);
      expect(result.failures).toEqual([]);
    } finally {
      await app.close();
    }
  });
}
