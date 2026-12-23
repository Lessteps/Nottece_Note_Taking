import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxEnv } from "./helpers";

/** Visible text below the WCAG AA contrast: 4.5:1, or 3:1 when it is large. It runs in the page. */
const lowContrast = () => {
  const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const cache = new Map<string, number[]>();
  /** Any CSS color, oklch() included, as red, green, blue and alpha. */
  const rgba = (colour: string): number[] => {
    if (!cache.has(colour)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      cache.set(colour, [d[0]!, d[1]!, d[2]!, d[3]! / 255]);
    }
    return cache.get(colour)!;
  };
  const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + under[i]! * (1 - top[3]!));
  const lum = (colour: number[]) => {
    const [r, g, b] = colour.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const found: { text: string; ratio: number; fg: string; bg: string; cls: string; style: string }[] = [];
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode.textContent!.trim();
    const el = texts.currentNode.parentElement!;
    if (!/[\p{L}\p{N}]/u.test(text) || el.closest(":disabled, [aria-disabled=true], option, script, style")) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    const backgrounds: number[][] = [];
    let opacity = 1;
    let done = false;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      opacity *= Number(s.opacity);
      done ||= s.textDecorationLine.includes("line-through");
      backgrounds.push(rgba(s.backgroundColor));
      if (backgrounds.at(-1)![3] === 1) break;
    }
    if (done) continue; // Finished items are crossed out and faded on purpose.
    const bg = backgrounds.reverse().reduce((under, top) => over(top, under), [255, 255, 255]);
    const style = getComputedStyle(el);
    const [r, g, b, a] = rgba(el instanceof SVGElement ? style.fill : style.color);
    const fg = over([r!, g!, b!, a! * opacity], bg);
    const [x, y] = [lum(fg), lum(bg)];
    const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) {
      found.push({
        text: text.slice(0, 40), ratio: Math.round(ratio * 100) / 100, fg: fg.map(Math.round).join(), bg: bg.map(Math.round).join(),
        cls: (el.getAttribute("class") ?? "").slice(0, 140), style: (el.getAttribute("style") ?? "").slice(0, 90),
      });
    }
  }
  return found;
};

const day = (ahead = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + ahead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// Colors are often picked while looking at the dark theme. This walks every module, every entry of its sidebar and every
// tab with the light theme, and reads the real colors: a rule on the tokens alone does not see a color written in a screen.
test("en el tema claro se lee el texto de todas las pantallas", async () => {
  test.setTimeout(240_000);
  const env = sandboxEnv();
  const plans = join(env.NV_E2E_HOME, "NoteVault", ".notevault", "mentor", "plans");
  mkdirSync(plans, { recursive: true });
  writeFileSync(join(plans, "p1.json"), JSON.stringify({
    id: "p1", name: "Plan", start: day(-20), end: day(150),
    subplans: [{
      id: "s1", area: "Backend", objective: "Aprender", weeks: [], requiredGoals: [], groups: [{ id: "g1", title: "Python" }],
      topics: ["Variables", "Funciones"].map((title, i) => ({ folder: `Programación/Backend/${title}`, title, targetWeek: i + 1, estMinutes: 30, group: "g1" })),
    }],
  }));
  const app = await electron.launch({
    args: [".", "--no-sandbox", "--disable-gpu"],
    cwd: join(dirname(fileURLToPath(import.meta.url)), ".."),
    env,
  });
  try {
    const page = await app.firstWindow();
    const rail = page.getByRole("navigation", { name: "Módulos", exact: true });
    await expect(rail).toBeVisible();
    const call = (method: string, ...args: unknown[]) =>
      page.evaluate(({ method, args }) => (window as unknown as { nv: { invoke: (m: string, a: unknown[]) => Promise<unknown> } }).nv.invoke(method, args), { method, args }) as Promise<{ id: string }>;

    const weekday = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"][new Date().getDay()];
    for (const name of ["Press de banca", "Remo con barra"]) {
      const exercise = await call("ex_save", "", { name, day: weekday });
      for (const back of [0, 7, 14]) await call("ex_mark", day(-back), exercise.id, true, 40, 8);
    }
    const food = (await call("fin_category_save", "", { name: "Comida", icon: "🍽️", colour: "#f6bf26", kind: "gasto" })).id;
    await call("fin_add", day(), { what: "Almuerzo", type: "gasto", amount_cents: 2_800_000, category: food });
    await call("fin_add", day(-1), { what: "Salario", type: "ingreso", amount_cents: 320_000_000 });
    await call("fin_goal_save", "", { name: "Viaje", target_cents: 400_000_000, suggested_cents: 25_000_000, show_in_daily: true, cadence: { mode: "rule", rule: "monthly" } });
    await call("fin_account_save", "", { name: "Ahorros", type: "banco", icon: "🏦", initial_balance_cents: 520_000_000 });
    await call("nutri_item_add", day(), "desayuno", { name: "Avena", calories: 340, protein: 12, carbs: 58, fat: 7, amount: 1, unit: "porción" });
    const project = await call("projects_create", { name: "Mudanza", key: "MUD" });
    for (const priority of [1, 2, 3, 4]) await call("projects_issue_create", project.id, { title: `Tarea ${priority}`, priority, due: day(priority - 2) });

    await page.getByRole("button", { name: "Cambiar tema" }).first().click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    const failures = new Map<string, string>();
    const seen = new Set<string>();
    const walked = new Set<string>();
    const check = async (where: string) => {
      await page.waitForTimeout(200);
      const text = await page.locator("body").innerText();
      if (seen.has(text)) return;
      seen.add(text);
      for (const f of await page.evaluate(lowContrast)) {
        const key = `${f.cls}|${f.style}|${f.fg}|${f.bg}`;
        if (!failures.has(key)) failures.set(key, `${f.ratio} "${f.text}" · ${where} · rgb(${f.fg}) on rgb(${f.bg}) · ${f.cls} ${f.style}`);
      }
    };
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
    expect([...failures.values()].sort()).toEqual([]);
  } finally {
    await app.close();
  }
});
