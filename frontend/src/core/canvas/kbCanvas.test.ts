// Knowledge-base concept maps (tools/kb_canvas.ts).
//
// The map of a concept has exactly four panels and none of the old defects:
// panels sized to their whole text, no group overlapping another, every arrow
// labelled, and a manifest that protects a canvas the user edited.
//
// Set KB_CANVAS_FOLDER to a real concept folder to generate it from a test run:
//
//   KB_CANVAS_FOLDER="C:/PROGRAMMING/Matemáticas/<area>/<concept>" \
//     npx vitest run src/core/canvas/kbCanvas.test.ts

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  buildConceptCanvas,
  cardWidth,
  findConceptFolders,
  findNote,
  findVaultRoot,
  generateAll,
  generateConcept,
  readConcept,
  verifyCanvas,
  writeGenerated,
} from "../../../tools/kb_canvas";
import { requiredTextHeight } from "./boxSizing";

const tmpRoots: string[] = [];
afterAll(() => {
  for (const r of tmpRoots) fs.rmSync(r, { recursive: true, force: true });
});

const CONCEPT_NOTE = `---
id: mat.prueba
title: Concepto de prueba
number: "1.9"
area: "1 Aritmética elemental y operativa"
subject: mathematics
prerequisites: []
status: draft
---

# 1.9 Concepto de prueba

## Requiere
- [[1.2 Suma y resta de enteros]] — operar respetando signos

## Explicación

### Qué es
Definición formal del concepto de prueba, con su notación.

### Modelo mental
La recta numérica como cinta métrica: cada paso a la derecha suma uno.

## Ejemplos

### Ejemplo 1 — Caso sencillo
- **Contexto:** partir de dos valores conocidos.
- **Caso:** comparar los dos valores.
- **Resultado esperado:** el menor es el que está más a la izquierda.
- **Por qué funciona:** el orden se decide con el signo de la diferencia.

### Ejemplo 2 — Caso con negativos
- **Contexto:** una deuda frente a un saldo.
- **Caso:** comparar -8 con -3.
- **Resultado esperado:** -8 < -3.
- **Por qué funciona:** la diferencia es positiva.

## Errores comunes

### Error 1 — Confundir magnitud con orden
- **Error:** escribir -10 > -2.
- **Síntoma:** los negativos salen al revés.
- **Causa:** se aplica la regla de los positivos.
- **Solución:** mirar la recta numérica.

## Tarjetas

### T1 · definicion
**P:** ¿Qué es el concepto de prueba?
**R:** Una definición.
`;

/** Temp vault with a prerequisite note and a concept note. */
function makeVault(conceptNote = CONCEPT_NOTE) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kbcanvas-"));
  tmpRoots.push(root);
  fs.mkdirSync(path.join(root, ".notevault", "estudio"), { recursive: true });
  const concepto = path.join(root, "Matemáticas", "1 Aritmética elemental y operativa", "1.9 Concepto de prueba");
  const prereq = path.join(root, "Matemáticas", "1 Aritmética elemental y operativa", "1.2 Suma y resta de enteros");
  fs.mkdirSync(concepto, { recursive: true });
  fs.mkdirSync(prereq, { recursive: true });
  fs.writeFileSync(path.join(concepto, "1.9 Concepto de prueba.md"), conceptNote, "utf-8");
  fs.writeFileSync(path.join(prereq, "1.2 Suma y resta de enteros.md"), "---\nnumber: \"1.2\"\n---\n\n# 1.2\n", "utf-8");
  return { root, concepto, prereq };
}

describe("readConcept", () => {
  it("reads the four panels of the new note schema", () => {
    const { root, concepto } = makeVault();
    const c = readConcept(concepto, root);
    expect(c.number).toBe("1.9");
    expect(c.prerequisites).toHaveLength(1);
    expect(c.prerequisites[0]?.reason).toBe("operar respetando signos");
    expect(c.prerequisites[0]?.note).toBe("Matemáticas/1 Aritmética elemental y operativa/1.2 Suma y resta de enteros/1.2 Suma y resta de enteros.md");
    expect(c.queEs).toContain("Definición formal");
    expect(c.modeloMental).toContain("cinta métrica");
    expect(c.examples).toHaveLength(2);
    expect(c.examples[0]?.fields.map((f) => f.label)).toEqual(["Contexto", "Caso", "Resultado esperado", "Por qué funciona"]);
    expect(c.errors).toHaveLength(1);
    expect(c.errors[0]?.fields.map((f) => f.label)).toEqual(["Error", "Síntoma", "Causa", "Solución"]);
    expect(c.warnings).toEqual([]);
  });

  it("warns when the mandatory sections are missing", () => {
    const { root, concepto } = makeVault("---\nnumber: \"1.9\"\n---\n\n# 1.9\n\n## Otra cosa\nnada\n");
    const c = readConcept(concepto, root);
    expect(c.warnings.join(" | ")).toContain('falta la sección "## Requiere"');
    expect(c.warnings.join(" | ")).toContain('falta "### Qué es"');
  });

  it("accepts an explicit 'Sin prerrequisitos'", () => {
    const note = CONCEPT_NOTE.replace(
      "- [[1.2 Suma y resta de enteros]] — operar respetando signos",
      "*Sin prerrequisitos.*",
    );
    const { root, concepto } = makeVault(note);
    const c = readConcept(concepto, root);
    expect(c.prerequisites).toEqual([]);
    expect(c.warnings).toEqual([]);
  });
});

describe("buildConceptCanvas", () => {
  it("produces a canvas with no geometric problem at all", () => {
    const { root, concepto } = makeVault();
    const doc = buildConceptCanvas(readConcept(concepto, root));
    expect(verifyCanvas(doc)).toEqual([]);
  });

  it("gives the four panels their own groups, horizontal example rows, and decision->fix mistake pairs", () => {
    const { root, concepto } = makeVault();
    const doc = buildConceptCanvas(readConcept(concepto, root));
    const labels = doc.nodes.filter((n) => n.type === "group").map((g) => g.label);
    expect(labels).toContain("Requiere");
    expect(labels).toContain("Explicación");
    expect(labels).toContain("Ejemplos");
    expect(labels).toContain("Errores comunes");
    expect(labels).toContain("Ejemplo 1 — Caso sencillo");
    // No redundant single-card inner group per mistake; mistakes use red decision -> green fix pairs
    expect(doc.nodes.some((n) => n.type === "nv-shape" && n.nv["shape"] === "start_end")).toBe(true);
    expect(doc.nodes.filter((n) => n.type === "nv-shape" && n.nv["shape"] === "display")).toHaveLength(2);
    expect(doc.nodes.filter((n) => n.type === "nv-shape" && n.nv["shape"] === "decision")).toHaveLength(1);
    const errorPanel = doc.nodes.find((n) => n.type === "text" && (n.text ?? "").includes("- **Solución:**"));
    expect(errorPanel).toBeDefined();
    expect(errorPanel?.text).toContain("- **Error:**");
  });

  it("sizes every panel to its whole text", () => {
    const { root, concepto } = makeVault();
    const doc = buildConceptCanvas(readConcept(concepto, root));
    for (const n of doc.nodes.filter((x) => x.type === "text")) {
      expect(n.height).toBeGreaterThanOrEqual(Math.ceil(requiredTextHeight(n.text ?? "", n.width)) - 1);
    }
  });

  it("labels structural inter-zone arrows and uses one clean connector into Examples and Mistakes", () => {
    const { root, concepto } = makeVault();
    const doc = buildConceptCanvas(readConcept(concepto, root));
    const labelled = doc.edges.filter((e) => e.label.trim().length > 0);
    expect(labelled.length).toBeGreaterThanOrEqual(4);
    const examplesGrp = doc.nodes.find((n) => n.type === "group" && n.label === "Ejemplos")!;
    const errorsGrp = doc.nodes.find((n) => n.type === "group" && n.label === "Errores comunes")!;
    expect(doc.edges.filter((e) => e.toNode === examplesGrp.id)).toHaveLength(1);
    expect(doc.edges.filter((e) => e.toNode === errorsGrp.id)).toHaveLength(1);
    expect(verifyCanvas(doc)).toEqual([]);
  });

  it("keeps every label clear of the cards, and no two labels on top of each other", () => {
    const { root, concepto } = makeVault();
    const doc = buildConceptCanvas(readConcept(concepto, root));
    const problems = verifyCanvas(doc);
    expect(problems.filter((p) => p.includes("pisa") || p.includes("se pisan"))).toEqual([]);
  });

  it("catches a label that lands on top of a card", () => {
    const { root, concepto } = makeVault();
    const doc = buildConceptCanvas(readConcept(concepto, root));
    expect(verifyCanvas(doc)).toEqual([]);
    const card = doc.nodes.find((n) => (n.text ?? "").startsWith("## Modelo mental"));
    expect(card).toBeDefined();
    if (card) card.y -= 80; // squeeze the gap so the arrow label no longer fits
    expect(verifyCanvas(doc).some((p) => p.includes("pisa la tarjeta"))).toBe(true);
  });

  it("survives a concept with many examples and errors without crowding the labels", () => {
    const extraExamples = Array.from({ length: 4 }, (_, i) => `
### Ejemplo ${i + 3} — Caso extra ${i}
- **Contexto:** situación de prueba número ${i}.
- **Caso:** el caso concreto del ejemplo extra ${i}.
- **Resultado esperado:** un resultado comprobable ${i}.
- **Por qué funciona:** porque la regla aplicada lo garantiza.
`).join("");
    const extraErrors = Array.from({ length: 4 }, (_, i) => `
### Error ${i + 2} — Error extra ${i}
- **Error:** se escribe mal el caso ${i}.
- **Síntoma:** el resultado sale invertido.
- **Causa:** se aplica la regla contraria.
- **Solución:** comprobar la definición antes de operar.
`).join("");
    // The extras must land *inside* their section, not after `## Tarjetas`.
    const many = CONCEPT_NOTE
      .replace("## Errores comunes", `${extraExamples}\n## Errores comunes`)
      .replace("## Tarjetas", `${extraErrors}\n## Tarjetas`);
    const { root, concepto } = makeVault(many);
    const c = readConcept(concepto, root);
    expect(c.examples).toHaveLength(6);
    expect(c.errors).toHaveLength(5);
    const doc = buildConceptCanvas(c);
    const problems = verifyCanvas(doc);
    for (const p of problems) process.stdout.write(`problem: ${p}\n`);
    expect(problems).toEqual([]);
  });

  it("draws the Requiere panel even when the concept has no prerequisites", () => {
    const note = CONCEPT_NOTE.replace(
      "- [[1.2 Suma y resta de enteros]] — operar respetando signos",
      "*Sin prerrequisitos.*",
    );
    const { root, concepto } = makeVault(note);
    const doc = buildConceptCanvas(readConcept(concepto, root));
    expect(doc.nodes.some((n) => n.type === "group" && n.label === "Requiere")).toBe(true);
    expect(doc.nodes.some((n) => (n.text ?? "").includes("Sin prerrequisitos"))).toBe(true);
    expect(verifyCanvas(doc)).toEqual([]);
  });
});

describe("writeGenerated", () => {
  it("mantiene un mapa visible y guarda las versiones editadas", () => {
    const { root, concepto } = makeVault();
    const doc = buildConceptCanvas(readConcept(concepto, root));
    const target = path.join(concepto, "1.9 Concepto de prueba — mapa.canvas");

    expect(writeGenerated(target, doc, root)).toContain("written");
    expect(fs.existsSync(target)).toBe(true);
    // Idempotent: the second pass overwrites its own output and leaves no copy.
    expect(writeGenerated(target, doc, root)).toContain("written");
    expect(fs.existsSync(target.replace(/\.canvas$/, ".nuevo.canvas"))).toBe(false);

    // Al regenerar un mapa editado, se conserva una copia recuperable.
    fs.appendFileSync(target, "\n", "utf-8");
    const edited = fs.readFileSync(target, "utf-8");
    expect(writeGenerated(target, doc, root)).toContain("written");
    expect(fs.readFileSync(target, "utf-8")).not.toBe(edited);
    expect(fs.existsSync(target.replace(/\.canvas$/, ".nuevo.canvas"))).toBe(false);
    const trash = path.join(root, ".trash", "mapas");
    const copies = fs.readdirSync(trash).map((d) => path.join(trash, d, path.relative(root, target)));
    expect(copies.some((p) => fs.existsSync(p) && fs.readFileSync(p, "utf-8") === edited)).toBe(true);
  });
});

describe("generateConcept", () => {
  // Needs no vault marker above the temp folder: this test points HOME elsewhere, so a real home
  // that holds a .notevault (Windows CI, where temp lives inside home) would become a higher vault.
  // There the previous scenario is covered by the next test, whose temp path spells home short.
  const markedAboveTmp = (() => {
    for (let dir = path.dirname(path.resolve(os.tmpdir())); ; dir = path.dirname(dir)) {
      if (fs.existsSync(path.join(dir, ".notevault")) || fs.existsSync(path.join(dir, ".obsidian"))) return true;
      if (path.dirname(dir) === dir) return false;
    }
  })();

  it.skipIf(markedAboveTmp)("does not take the home folder for the vault when home is reached by another path", () => {
    // On Windows os.tmpdir() spells home with its short 8.3 name (RUNNER~1) and os.homedir() with
    // the long one; a symlink reproduces the same "two paths, one folder" anywhere.
    const real = fs.mkdtempSync(path.join(os.tmpdir(), "kbhome-"));
    tmpRoots.push(real);
    const alias = `${real}-alias`;
    fs.symlinkSync(real, alias, "dir");
    tmpRoots.push(alias);
    fs.mkdirSync(path.join(real, ".notevault"));
    const vault = path.join(real, "docs", "vault");
    fs.mkdirSync(path.join(vault, ".notevault"), { recursive: true });
    fs.mkdirSync(path.join(vault, "concepto"));
    const before = process.env.HOME;
    const beforeProfile = process.env.USERPROFILE;
    process.env.HOME = alias;
    process.env.USERPROFILE = alias;
    try {
      expect(findVaultRoot(path.join(vault, "concepto"))).toBe(vault);
    } finally {
      process.env.HOME = before;
      process.env.USERPROFILE = beforeProfile;
    }
  });

  it("finds the vault root and the prerequisite note", () => {
    const { root, concepto } = makeVault();
    expect(findVaultRoot(concepto)).toBe(root);
    expect(findNote("1.2 Suma y resta de enteros", root)).toContain("1.2 Suma y resta de enteros.md");
  });

  const real = process.env.KB_CANVAS_FOLDER;
  (real ? it : it.skip)("generates the real concept canvas and verifies it", () => {
    const dryRun = process.env.KB_CANVAS_DRY === "1";
    const r = generateConcept(real as string, { dryRun });
    for (const line of r.lines) process.stdout.write(`${line}\n`);
    for (const w of r.warnings) process.stdout.write(`warning: ${w}\n`);
    for (const p of r.problems) process.stdout.write(`problem: ${p}\n`);
    process.stdout.write(`${r.written}\n`);
    expect(r.problems).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  const all = process.env.KB_CANVAS_ALL;
  (all ? it : it.skip)("generates every concept map under KB_CANVAS_ALL", () => {
    const r = generateAll(all as string, { dryRun: process.env.KB_CANVAS_DRY === "1" });
    for (const line of r.lines) process.stdout.write(`${line}\n`);
    for (const w of r.warnings) process.stdout.write(`warning: ${w}\n`);
    process.stdout.write(
      `conceptos: ${r.folders} · escritos: ${r.written} · conservados: ${r.kept} · `
      + `bloqueados: ${r.blocked.length} · avisos: ${r.warnings.length}\n`,
    );
    expect(r.blocked).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
});

describe("findConceptFolders", () => {
  const root = process.env.KB_CANVAS_ALL;
  (root ? it : it.skip)("finds every concept folder of a knowledge base", () => {
    const folders = findConceptFolders(root as string);
    expect(folders.length).toBeGreaterThan(0);
    for (const f of folders) {
      expect(fs.existsSync(path.join(f, `${path.basename(f)}.md`))).toBe(true);
    }
    process.stdout.write(`carpetas de concepto: ${folders.length}\n`);
  });
});

describe("code inside a concept note", () => {
  const NOTE = [
    "---",
    "id: prog.fundamentos.bucles",
    'title: Bucles',
    'number: "1.19"',
    'area: "1 Fundamentos"',
    "subject: programming",
    "prerequisites: []",
    "---",
    "",
    "# 1.19 Bucles",
    "",
    "## Requiere",
    "*Sin prerrequisitos.*",
    "",
    "## Explicación",
    "",
    "### Qué es",
    "Un bucle repite un bloque.",
    "",
    "```python",
    "# esto es un comentario, no un encabezado",
    "for i in range(3):",
    "    print(i)",
    "```",
    "",
    "### Modelo mental",
    "Una cinta que da vueltas.",
    "",
    "## Ejemplos",
    "",
    "### Ejemplo 1 — contar",
    "- **Contexto:** Contar tres veces.",
    "- **Caso:**",
    "```python",
    "total = 0",
    "",
    "# suma",
    "for n in [1, 2, 3]:",
    "    total += n",
    "```",
    "- **Resultado esperado:** `total` vale 6.",
    "- **Por qué funciona:** acumula en cada vuelta.",
    "",
    "## Errores comunes",
    "",
    "### Error 1 — off by one",
    "- **Error:** range(1, 3).",
    "- **Síntoma:** falta un elemento.",
    "- **Causa:** el final es exclusivo.",
    "- **Solución:** range(1, 4).",
    "",
  ].join("\n");

  it("keeps a # line inside a fence out of the headings and keeps the code's line breaks", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv_kbcode_"));
    tmpRoots.push(root);
    fs.mkdirSync(path.join(root, ".notevault"), { recursive: true });
    const folder = path.join(root, "Programación", "1 Fundamentos", "1.19 Bucles");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "1.19 Bucles.md"), NOTE, "utf-8");
    const concept = readConcept(folder, root);
    expect(concept.warnings).toEqual([]);
    expect(concept.queEs).toContain("# esto es un comentario, no un encabezado");
    expect(concept.queEs).toContain("for i in range(3):\n    print(i)");
    const caso = concept.examples[0]!.fields.find((f) => f.label === "Caso")!.text;
    expect(caso).toContain("total = 0\n\n# suma\nfor n in [1, 2, 3]:\n    total += n");
    expect(concept.examples[0]!.fields.map((f) => f.label)).toEqual(["Contexto", "Caso", "Resultado esperado", "Por qué funciona"]);
    expect(verifyCanvas(buildConceptCanvas(concept))).toEqual([]);
  });

  it("widens code cards and ensures example groups wrap their cards with padding", () => {
    expect(cardWidth("texto simple sin codigo")).toBe(460);
    expect(cardWidth("```python\n" + "x".repeat(80) + "\n```")).toBeGreaterThan(700);

    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv_kbcode_wrap_"));
    tmpRoots.push(root);
    fs.mkdirSync(path.join(root, ".notevault"), { recursive: true });
    const folder = path.join(root, "Programación", "1 Fundamentos", "1.19 Bucles");
    fs.mkdirSync(folder, { recursive: true });
    const noteWithWideCode = NOTE.replace(
      "total = 0",
      "total_processed_accumulator = 0  # this is a long didactic comment explaining state",
    );
    fs.writeFileSync(path.join(folder, "1.19 Bucles.md"), noteWithWideCode, "utf-8");
    const concept = readConcept(folder, root);
    const doc = buildConceptCanvas(concept);
    expect(verifyCanvas(doc)).toEqual([]);

    const caseCard = doc.nodes.find((n) => n.type === "text" && (n.text ?? "").includes("total_processed_accumulator"));
    expect(caseCard).toBeDefined();
    expect(caseCard!.width).toBeGreaterThan(460);

    const exGroup = doc.nodes.find((n) => n.type === "group" && n.label.includes("Ejemplo 1"));
    expect(exGroup).toBeDefined();
    // Group wraps the full horizontal row (Case -> Result -> Why) with padding
    expect(exGroup!.width).toBeGreaterThan(caseCard!.width + 48);
    expect(caseCard!.x).toBeGreaterThanOrEqual(exGroup!.x + 24);
    expect(caseCard!.x + caseCard!.width).toBeLessThanOrEqual(exGroup!.x + exGroup!.width - 24);
  });
});

describe("English concept notes (programming)", () => {
  const NOTE = [
    "---",
    "id: prog.fundamentals.loops",
    "title: While loops",
    'number: "1.19"',
    'area: "1 Fundamentals"',
    "subject: programming",
    "---",
    "",
    "# 1.19 While loops",
    "",
    "## Requires",
    "*No prerequisites.*",
    "",
    "## Explanation",
    "",
    "### What it is",
    "A loop repeats a block while a condition holds.",
    "",
    "```python",
    "# counts down",
    "while n > 0:",
    "    n -= 1",
    "```",
    "",
    "### Mental model",
    "A tape that keeps turning until the condition is false.",
    "",
    "## Examples",
    "",
    "### Example 1 — countdown",
    "- **Context:** A retry counter.",
    "- **Case:**",
    "```python",
    "n = 3",
    "while n > 0:",
    "    n -= 1",
    "```",
    "- **Expected result:** `n` is 0.",
    "- **Why it works:** the condition is re-evaluated each turn.",
    "",
    "## Common mistakes",
    "",
    "### Error 1 — infinite loop",
    "- **Mistake:** forgetting to update `n`.",
    "- **Symptom:** the program never ends.",
    "- **Cause:** the condition never becomes false.",
    "- **Fix:** change the variable inside the loop.",
    "",
  ].join("\n");

  it("reads English headings and fields and draws the panels in English", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv_kben_"));
    tmpRoots.push(root);
    fs.mkdirSync(path.join(root, ".notevault"), { recursive: true });
    const folder = path.join(root, "Programación", "1 Fundamentals", "1.19 While loops");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "1.19 While loops.md"), NOTE, "utf-8");
    const concept = readConcept(folder, root);
    expect(concept.lang).toBe("en");
    expect(concept.warnings).toEqual([]);
    expect(concept.examples[0]!.fields.map((f) => f.label)).toEqual(["Context", "Case", "Expected result", "Why it works"]);
    expect(concept.errors[0]!.fields.map((f) => f.label)).toEqual(["Mistake", "Symptom", "Cause", "Fix"]);
    const doc = buildConceptCanvas(concept);
    expect(verifyCanvas(doc)).toEqual([]);
    const groups = doc.nodes.filter((n) => n.type === "group").map((n) => n.label);
    expect(groups).toEqual(expect.arrayContaining(["Requires", "Explanation", "Examples", "Common mistakes"]));
    const labels = doc.edges.map((e) => e.label);
    expect(labels).toEqual(expect.arrayContaining(["is understood with", "applied in", "fails when"]));
    expect(JSON.stringify(doc)).not.toMatch(/Requiere|Explicación|se aplica en/);
  });
});

describe("step-by-step Case (programming)", () => {
  it("keeps numbered steps and commented code on their own lines", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv_kbsteps_"));
    tmpRoots.push(root);
    fs.mkdirSync(path.join(root, ".notevault"), { recursive: true });
    const folder = path.join(root, "Programación", "1 Fundamentals", "1.19 While loops");
    fs.mkdirSync(folder, { recursive: true });
    const note = [
      "# 1.19 While loops", "", "## Requires", "*No prerequisites.*", "",
      "## Explanation", "", "### What it is", "A loop repeats.", "", "### Mental model", "A tape.", "",
      "## Examples", "", "### Example 1 — countdown",
      "- **Context:** A retry counter.",
      "- **Case:** Steps:",
      "1. Start with n = 3.",
      "2. Subtract one each turn.",
      "```python",
      "n = 3  # start with three tries",
      "```",
      "- **Expected result:** `n` is 0.",
      "- **Why it works:** the condition is re-checked.", "",
    ].join("\n");
    fs.writeFileSync(path.join(folder, "1.19 While loops.md"), note, "utf-8");
    const text = readConcept(folder, root).examples[0]!.fields.find((f) => f.label === "Case")!.text;
    expect(text).toContain("Steps:\n1. Start with n = 3.\n2. Subtract one each turn.");
    expect(text).toContain("# start with three tries");
  });
});

describe("explicación en módulos funcionales", () => {
  const NOTE = `---\nnumber: "2.1.5"\n---\n\n# 2.1.5 T\n\n## Requires\n*No prerequisites.*\n\n## Explanation\n\n### What it is\n**In one sentence.** A thing.\n\n### How it is organised\nThe parts.\n\n### How it works in the real world\nWhere it is used.\n\n## Examples\n\n## Common mistakes\n`;
  it("lee todos los módulos tras «What it is», en orden, y dibuja un panel por módulo", () => {
    const { root, concepto } = makeVault(NOTE);
    const c = readConcept(concepto, root);
    expect(c.modules.map((m) => m.title)).toEqual(["How it is organised", "How it works in the real world"]);
    expect(c.warnings.join(" | ")).not.toMatch(/Mental model|módulo/);
    const doc = buildConceptCanvas(c);
    const texts = doc.nodes.filter((n) => n.type === "text").map((n) => String((n as { text?: string }).text));
    expect(texts.some((t) => t.startsWith("## How it is organised"))).toBe(true);
    expect(texts.some((t) => t.startsWith("## How it works in the real world"))).toBe(true);
  });

  it("reconoce etiquetas alternas de ejemplos y errores en inglés sin dejar tarjetas desconectadas", () => {
    const altNote = [
      "---",
      'number: "4.0.1"',
      'title: "First request"',
      "subject: programming",
      "---",
      "",
      "# 4.0.1 First request",
      "",
      "## Requires",
      "*No prerequisites.*",
      "",
      "## Explanation",
      "",
      "### What it is",
      "**In one sentence.** A client sends an HTTP request and a server returns an HTTP response.",
      "",
      "### How it is organised",
      "- **Client:** sends requests.",
      "",
      "## Examples",
      "",
      "### Example 1 — Health check",
      "- **What is solved:** Checking whether the server responds.",
      "- **What goes in and what comes out:**",
      "  ```http",
      "  GET /health HTTP/1.1",
      "  ```",
      "- **Why it works:** The server matches `/health` and returns `200 OK`.",
      "- **What changes if:** Requesting `/helth` returns `404 Not Found`.",
      "",
      "## Common mistakes",
      "",
      "### Mistake 1 — Confusing connection errors with 404",
      "- **What fails:** Debugging routes when the server is stopped.",
      "- **Why it happens:** Both show errors in the browser.",
      "- **How to recognise it:** `ERR_CONNECTION_REFUSED` has no HTTP status code.",
      "- **How to fix it:** Check DevTools Network tab first.",
      "",
    ].join("\n");
    const { root, concepto } = makeVault(altNote);
    const c = readConcept(concepto, root);
    expect(c.warnings).toEqual([]);
    const doc = buildConceptCanvas(c);
    expect(verifyCanvas(doc)).toEqual([]);
  });
});
