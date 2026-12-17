/**
 * Skill Gym v3.1 — Lógica de Programación (Fase 4 · R0 Approved Bank).
 * - Every exercise has >= 2 datasets (visible + hidden), a referenceSolution, and a buggyVariant.
 * - Verified deterministically by `runLogicContentGate()` in `logicGymRunner.ts`.
 */

import {
  scoreDifficulty,
  type ApprovedGymExercise,
  type GymSublevel,
} from "./skillGymV3";

function makeLogicEx(params: {
  id: string;
  subcategoryId: string;
  skillId: string;
  sublevel: GymSublevel;
  title: string;
  prompt: string;
  starterCode: string;
  referenceSolution: string;
  buggyVariant: string;
  visible: { args: unknown[]; expected: unknown };
  hidden: { args: unknown[]; expected: unknown };
  hints: string[];
}): ApprovedGymExercise {
  const difficulty: ApprovedGymExercise["difficulty"] = {
    conceptsCombined: 1,
    solutionSize: 1,
    edgeCases: params.sublevel >= 2 ? 2 : 1,
    scaffolding: params.sublevel === 3 ? 3 : 2,
    ambiguity: 1,
  };
  const { total, rank } = scoreDifficulty(difficulty);
  return {
    id: params.id,
    fingerprintKey: params.id,
    categoryId: "logic",
    subcategoryId: params.subcategoryId,
    skillIds: [params.skillId],
    engine: "javascript",
    rank,
    sublevel: params.sublevel,
    scaffoldingKind: params.sublevel === 3 ? "from_scratch" : "fill_blanks",
    difficulty,
    difficultyTotal: total,
    title: params.title,
    statement: params.prompt,
    starterCode: params.starterCode,
    hints: params.hints,
    datasets: [
      {
        id: "v",
        visibility: "visible",
        label: "Dataset visible",
        seedSql: JSON.stringify({ fnName: "solve", ...params.visible }),
        expectedRows: [{ result: params.visible.expected }],
      },
      {
        id: "h",
        visibility: "hidden",
        label: "Dataset oculto",
        seedSql: JSON.stringify({ fnName: "solve", ...params.hidden }),
        expectedRows: [{ result: params.hidden.expected }],
      },
    ],
    referenceSolution: params.referenceSolution,
    buggyVariant: params.buggyVariant,
  };
}

export const LOGIC_R0_BANK: readonly ApprovedGymExercise[] = [
  // 1) logic.flow.guard_clauses (3 exercises, S1-S3)
  makeLogicEx({
    id: "logic_r0_guard_1",
    subcategoryId: "logic.flow",
    skillId: "logic.flow.guard_clauses",
    sublevel: 1,
    title: "Guard Clause: Descuento seguro #1",
    prompt: "Implementa `solve(price, discountPct)`: si `price <= 0` devuelve `0`; si `discountPct <= 0` devuelve `price`; si `discountPct >= 100` devuelve `0`; en otro caso devuelve `Math.round(price * (1 - discountPct / 100))`.",
    starterCode: "function solve(price, discountPct) {\n  // Usa guard clauses con early return\n  return 0;\n}",
    referenceSolution:
      "function solve(price, discountPct) {\n  if (price <= 0) return 0;\n  if (discountPct <= 0) return price;\n  if (discountPct >= 100) return 0;\n  return Math.round(price * (1 - discountPct / 100));\n}",
    buggyVariant:
      "function solve(price, discountPct) {\n  return Math.round(price * (1 - discountPct / 100));\n}",
    visible: { args: [200, 150], expected: 0 },
    hidden: { args: [200, -10], expected: 200 },
    hints: ["Valida primero los casos límite (price <= 0, discountPct <= 0 y discountPct >= 100) con return temprano."],
  }),
  makeLogicEx({
    id: "logic_r0_guard_2",
    subcategoryId: "logic.flow",
    skillId: "logic.flow.guard_clauses",
    sublevel: 2,
    title: "Guard Clause: Clasificar acceso HTTP #2",
    prompt: "Implementa `solve(user)` donde `user` puede ser `null` o `{ active, role }`. Si `!user` devuelve `'401'`; si `!user.active` devuelve `'403'`; si `user.role === 'admin'` devuelve `'200:admin'`; en otro caso `'200:user'`.",
    starterCode: "function solve(user) {\n  // Maneja null y usuario inactivo antes del camino feliz\n  return '';\n}",
    referenceSolution:
      "function solve(user) {\n  if (!user) return '401';\n  if (!user.active) return '403';\n  if (user.role === 'admin') return '200:admin';\n  return '200:user';\n}",
    buggyVariant:
      "function solve(user) {\n  if (user.role === 'admin') return '200:admin';\n  return '200:user';\n}",
    visible: { args: [null], expected: "401" },
    hidden: { args: [{ active: false, role: "admin" }], expected: "403" },
    hints: ["Comprueba `if (!user)` antes de leer `user.active` o `user.role`."],
  }),
  makeLogicEx({
    id: "logic_r0_guard_3",
    subcategoryId: "logic.flow",
    skillId: "logic.flow.guard_clauses",
    sublevel: 3,
    title: "Guard Clause: División segura con fallback #3",
    prompt: "Implementa `solve(a, b, fallback)`: si `typeof a !== 'number' || typeof b !== 'number' || b === 0` devuelve `fallback`; en otro caso devuelve `Math.floor(a / b)`.",
    starterCode: "function solve(a, b, fallback) {\n  // Valida tipos y división entre cero\n}",
    referenceSolution:
      "function solve(a, b, fallback) {\n  if (typeof a !== 'number' || typeof b !== 'number' || b === 0) return fallback;\n  return Math.floor(a / b);\n}",
    buggyVariant: "function solve(a, b, fallback) {\n  return Math.floor(a / b);\n}",
    visible: { args: [10, 0, -1], expected: -1 },
    hidden: { args: [25, 4, 0], expected: 6 },
    hints: ["Verifica `b === 0` y que ambos argumentos sean `number` antes de dividir."],
  }),

  // 2) logic.linear.frequency_map (3 exercises, S1-S3)
  makeLogicEx({
    id: "logic_r0_freq_1",
    subcategoryId: "logic.linear",
    skillId: "logic.linear.frequency_map",
    sublevel: 1,
    title: "Frequency Map: Contar ocurrencias #1",
    prompt: "Implementa `solve(tags)` que reciba un array de strings y devuelva un objeto `{ [tag]: count }` en O(n).",
    starterCode: "function solve(tags) {\n  const freq = {};\n  return freq;\n}",
    referenceSolution:
      "function solve(tags) {\n  const freq = {};\n  for (const t of tags) freq[t] = (freq[t] || 0) + 1;\n  return freq;\n}",
    buggyVariant: "function solve(tags) {\n  const freq = {};\n  for (const t of tags) freq[t] = 1;\n  return freq;\n}",
    visible: { args: [["sql", "js", "sql"]], expected: { js: 1, sql: 2 } },
    hidden: { args: [["a", "b", "a", "a", "c"]], expected: { a: 3, b: 1, c: 1 } },
    hints: ["Usa `freq[t] = (freq[t] || 0) + 1` en un único bucle `for...of`."],
  }),
  makeLogicEx({
    id: "logic_r0_freq_2",
    subcategoryId: "logic.linear",
    skillId: "logic.linear.frequency_map",
    sublevel: 2,
    title: "Frequency Map: Primer elemento único #2",
    prompt: "Implementa `solve(items)` que devuelva el primer string que aparece exactamente 1 vez en `items`, o `null` si todos se repiten.",
    starterCode: "function solve(items) {\n  // 1) Cuenta frecuencias  2) Encuentra el primero con count === 1\n  return null;\n}",
    referenceSolution:
      "function solve(items) {\n  const freq = {};\n  for (const x of items) freq[x] = (freq[x] || 0) + 1;\n  for (const x of items) if (freq[x] === 1) return x;\n  return null;\n}",
    buggyVariant: "function solve(items) {\n  return items[0] || null;\n}",
    visible: { args: [["a", "b", "a", "c"]], expected: "b" },
    hidden: { args: [["x", "x", "y", "y"]], expected: null },
    hints: ["Haz dos pasadas O(n): la primera llena el mapa de frecuencias y la segunda devuelve el primero con frecuencia 1."],
  }),
  makeLogicEx({
    id: "logic_r0_freq_3",
    subcategoryId: "logic.linear",
    skillId: "logic.linear.frequency_map",
    sublevel: 3,
    title: "Frequency Map: Detectar duplicados en O(n) #3",
    prompt: "Implementa `solve(ids)` que devuelva `true` si existe al menos un ID repetido en el array `ids`, o `false` si todos son únicos.",
    starterCode: "function solve(ids) {\n  // Usa un Set para O(n)\n  return false;\n}",
    referenceSolution:
      "function solve(ids) {\n  const seen = new Set();\n  for (const id of ids) {\n    if (seen.has(id)) return true;\n    seen.add(id);\n  }\n  return false;\n}",
    buggyVariant: "function solve(ids) {\n  return ids.length > 3;\n}",
    visible: { args: [[1, 2, 3, 2]], expected: true },
    hidden: { args: [[10, 20, 30, 40]], expected: false },
    hints: ["Guarda cada elemento en un `Set` y retorna `true` en cuanto `seen.has(id)` sea verdadero."],
  }),

  // 3) logic.arch.pure_pipelines (3 exercises, S1-S3)
  makeLogicEx({
    id: "logic_r0_pipe_1",
    subcategoryId: "logic.arch_debug",
    skillId: "logic.arch.pure_pipelines",
    sublevel: 1,
    title: "Pipeline Puro: Total de pedidos pagados #1",
    prompt: "Implementa `solve(orders)` donde cada pedido es `{ status, amount }`. Devuelve la suma de `amount` solo para pedidos con `status === 'paid'` usando `filter` y `reduce`.",
    starterCode: "function solve(orders) {\n  return 0;\n}",
    referenceSolution:
      "function solve(orders) {\n  return orders.filter((o) => o.status === 'paid').reduce((acc, o) => acc + o.amount, 0);\n}",
    buggyVariant: "function solve(orders) {\n  return orders.reduce((acc, o) => acc + o.amount, 0);\n}",
    visible: {
      args: [[{ status: "paid", amount: 40 }, { status: "refunded", amount: 20 }, { status: "paid", amount: 60 }]],
      expected: 100,
    },
    hidden: {
      args: [[{ status: "pending", amount: 90 }, { status: "paid", amount: 15 }]],
      expected: 15,
    },
    hints: ["Encadena `.filter(o => o.status === 'paid').reduce((acc, o) => acc + o.amount, 0)`."],
  }),
  makeLogicEx({
    id: "logic_r0_pipe_2",
    subcategoryId: "logic.arch_debug",
    skillId: "logic.arch.pure_pipelines",
    sublevel: 2,
    title: "Pipeline Puro: Normalizar emails únicos #2",
    prompt: "Implementa `solve(emails)` que recorte espacios (`trim`), convierta a minúsculas (`toLowerCase`), elimine vacíos y devuelva un array ordenado alfabéticamente sin duplicados.",
    starterCode: "function solve(emails) {\n  return [];\n}",
    referenceSolution:
      "function solve(emails) {\n  return [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))].sort();\n}",
    buggyVariant: "function solve(emails) {\n  return emails.map((e) => e.toLowerCase());\n}",
    visible: { args: [["  Ana@Test.com ", "ana@test.com", ""]], expected: ["ana@test.com"] },
    hidden: { args: [["B@x.io", " a@x.io ", "b@x.io"]], expected: ["a@x.io", "b@x.io"] },
    hints: ["Combina `.map(e => e.trim().toLowerCase()).filter(Boolean)`, `new Set(...)` y `.sort()`."],
  }),
  makeLogicEx({
    id: "logic_r0_pipe_3",
    subcategoryId: "logic.arch_debug",
    skillId: "logic.arch.pure_pipelines",
    sublevel: 3,
    title: "Pipeline Puro: Agrupar nombres por rol #3",
    prompt: "Implementa `solve(users)` donde cada usuario es `{ name, role }`. Devuelve un objeto `{ [role]: string[] }` agrupando los nombres sin mutar el array original.",
    starterCode: "function solve(users) {\n  return {};\n}",
    referenceSolution:
      "function solve(users) {\n  return users.reduce((acc, u) => {\n    if (!acc[u.role]) acc[u.role] = [];\n    acc[u.role].push(u.name);\n    return acc;\n  }, {});\n}",
    buggyVariant: "function solve(users) {\n  return users.reduce((acc, u) => ({ ...acc, [u.role]: u.name }), {});\n}",
    visible: {
      args: [[{ name: "Ana", role: "dev" }, { name: "Luis", role: "qa" }, { name: "Mia", role: "dev" }]],
      expected: { dev: ["Ana", "Mia"], qa: ["Luis"] },
    },
    hidden: {
      args: [[{ name: "Zoe", role: "ops" }, { name: "Leo", role: "ops" }]],
      expected: { ops: ["Zoe", "Leo"] },
    },
    hints: ["En `reduce`, inicializa `acc[u.role] = acc[u.role] || []` y haz `push(u.name)`."],
  }),
];
