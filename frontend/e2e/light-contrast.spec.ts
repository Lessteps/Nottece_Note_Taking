import { test, expect } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { contrastCheck, openLight } from "./contrast";

// Colors are often picked while looking at the dark theme. This walks every module, every entry of its sidebar and every
// tab with the light theme, and reads the real colors: a rule on the tokens alone does not see a color written in a screen.
test("en el tema claro se lee el texto de todas las pantallas", async () => {
  test.setTimeout(240_000);
  const { app, page, rail } = await openLight();
  try {
    const { check, seen, failures } = contrastCheck(page);
    const walked = new Set<string>();
    /** Clicks each visible element of a list once, by position; the list may change while it is walked. */
    const walk = async (selector: string, where: string, inside?: (where: string) => Promise<void>) => {
      const list = page.locator(selector).filter({ visible: true });
      // The same row of tabs (the days, the filters…) is walked once, not on every screen that shows it.
      const labels = (await list.allTextContents()).join("|");
      if (walked.has(labels)) return;
      walked.add(labels);
      const total = Math.min(await list.count(), 40);
      for (let i = 0; i < total; i++) {
        const item = list.nth(i);
        const label = ((await item.textContent({ timeout: 500 }).catch(() => null)) ?? "").trim().slice(0, 30);
        if (!label || !(await item.click({ timeout: 400 }).then(() => true, () => false))) continue;
        await check(`${where} › ${label}`);
        await inside?.(`${where} › ${label}`);
      }
    };
    const TABS = "[role=tab]";
    const names = await rail.getByRole("button").evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label") ?? ""));
    for (const name of names.filter((n) => n && n !== "Navegador Web")) {
      if (process.env.NV_CONTRAST_LOG) console.log(name, seen.size, Math.round(performance.now() / 1000));
      await rail.getByRole("button", { name, exact: true }).click();
      await page.waitForTimeout(500);
      await check(name);
      await walk(TABS, name);
      await walk('aside nav:not([aria-label="Módulos"]) button', name, (where) => walk(TABS, where));
    }
    await rail.getByRole("button", { name: "Proyectos", exact: true }).click();
    await page.getByRole("button", { name: /Mudanza/ }).first().click();
    for (const tab of ["Resumen", "Hoy", "Submetas", "Tablero", "Lista", "Calendario", "Notas"]) {
      await page.getByText(tab, { exact: true }).last().click();
      await check(`Mudanza › ${tab}`);
    }
    if (process.env.NV_CONTRAST_LOG) writeFileSync(process.env.NV_CONTRAST_LOG, [...seen].map((s) => s.replace(/\s+/g, " ").slice(0, 400)).join("\n---\n"));
    // Without this, a change in the sidebar would leave the walk going in circles over the same screens.
    expect(seen.size, "different screens visited").toBeGreaterThan(40);
    expect(failures()).toEqual([]);
  } finally {
    await app.close();
  }
});
