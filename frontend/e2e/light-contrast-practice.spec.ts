import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { contrastCheck, openLight } from "./contrast";

test("en el tema claro se lee el Gimnasio de Habilidades con un reto y un examen", async () => {
  test.setTimeout(120_000);
  const { app, page, rail } = await openLight();
  try {
    const { check, failures } = contrastCheck(page);
    await rail.getByRole("button", { name: "Mentor", exact: true }).click();
    await page.getByRole("radio", { name: /Atomic/ }).click();
    await page.getByRole("button", { name: "Gimnasio de Habilidades" }).click();
    await expect(page.getByTestId("gym-catalog-grid")).toBeVisible();
    await check("Gimnasio");
    await page.getByTestId("gym-toggle-generator-btn").click();
    await check("Gimnasio › Generar");
    const categories = page.getByRole("navigation", { name: "Categorías" }).getByRole("button");
    for (let i = (await categories.count()) - 1; i >= 0; i--) {
      await categories.nth(i).click();
      await check(`Gimnasio › categoría ${i}`);
    }
    await page.getByTestId("gym-open-drill-btn").and(page.locator(":enabled")).first().click();
    await check("Reto");
    const hint = page.getByRole("button", { name: /pista/i }).first();
    if (await hint.isEnabled()) await hint.click();
    await page.getByTestId("gym-answer-textarea").fill("SELECT 1;");
    await page.getByTestId("gym-run-deterministic-btn").click();
    await expect(page.getByTestId("gym-deterministic-result")).toBeVisible({ timeout: 30_000 });
    await check("Reto › Resultado");
    await page.getByTestId("gym-back-to-catalog-btn").click();
    await page.getByTestId("gym-placement-exam-btn").click();
    await expect(page.getByTestId("gym-placement-view")).toBeVisible();
    await check("Examen");
    expect(failures()).toEqual([]);
  } finally {
    await app.close();
  }
});

const PRACTICE = "Programación/Backend/Variables/Ejercicios";
const exercise = (mode: string) => `---
type: exercise
id: ${mode}-1
subject: programming
title: Ejercicio ${mode}
mode: ${mode}
difficulty: 2
language: python
---

## Statement
Explain what \`x = 1\` does and complete the [link](https://example.com).

| Column | Value |
| --- | --- |
| a | 1 |

\`\`\`python
@cached
def total(items: list) -> int:  # adds the prices
    return sum(i["price"] for i in items) + 0 if items else None
\`\`\`

## Hints
1. Think about names.
2. Think about values.

## Solution
It binds a name to a value.
`;
const MODES = ["explain", "implement", "debug", "true_false", "cloze", "pg_quiz", "project_structure", "commands"];

test("en el tema claro se lee la práctica de ejercicios, con su corrección", async () => {
  test.setTimeout(120_000);
  const { app, page, rail, call } = await openLight((vault) => {
    for (const mode of MODES) {
      mkdirSync(join(vault, PRACTICE, mode), { recursive: true });
      writeFileSync(join(vault, PRACTICE, mode, `Ejercicio ${mode}.md`), exercise(mode));
    }
  });
  try {
    const { check, failures } = contrastCheck(page);
    // One right, one wrong: the correction of an agent, without any AI.
    for (const [mode, score] of [["explain", 100], ["debug", 30]] as const) {
      const rel = `${PRACTICE}/${mode}/Ejercicio ${mode}.md`;
      const { request } = await call("practice_grade", rel, "An answer.", 1, 60, false, "handoff") as unknown as { request: string };
      await call("practice_reply", rel, request, JSON.stringify({
        score, verdict: score === 100 ? "correct" : "incorrect", rubric: [{ criterion: "Clarity", score, max: 100, comment: "Clear" }],
        errors: score === 100 ? [] : [{ type: "concept", description: "It is a name", correction: "x is a name" }], feedback: "Good work", next_step: "Go on",
      }));
    }
    await rail.getByRole("button", { name: "Notas", exact: true }).click();
    for (const mode of MODES) {
      await page.keyboard.press("ControlOrMeta+p");
      await page.getByRole("dialog").getByRole("textbox").fill(`Ejercicio ${mode}`);
      await page.waitForTimeout(300);
      await page.keyboard.press("Enter");
      await expect(page.getByText("Statement", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
      await check(`Práctica › ${mode}`);
      for (const name of [/Teoría/i, /pista/i, /otra IA/i, /solución/i]) {
        if (!(await page.locator("main").getByRole("button", { name }).first().click({ timeout: 600 }).then(() => true, () => false))) continue;
        await check(`Práctica › ${mode} › ${name.source}`);
      }
    }
    expect(failures()).toEqual([]);
  } finally {
    await app.close();
  }
});
