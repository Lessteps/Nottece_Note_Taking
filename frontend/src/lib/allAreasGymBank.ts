/**
 * Starter R0 Approved Exercises for Frontend (HTML/CSS), Backend (HTTP/REST),
 * and Tooling (Git/Shell) so all 5 Skill Gym categories have live deterministic drills.
 */

import {
  scoreDifficulty,
  type ApprovedGymExercise,
  type GymCategoryId,
  type GymEngineId,
  type GymSublevel,
} from "./skillGymV3";
import type { PatternCheckDataset } from "./allAreasGymRunner";

function makePatternEx(params: {
  id: string;
  categoryId: GymCategoryId;
  subcategoryId: string;
  skillId: string;
  engine: GymEngineId;
  sublevel: GymSublevel;
  title: string;
  statement: string;
  starterCode: string;
  referenceSolution: string;
  buggyVariant: string;
  visible: PatternCheckDataset;
  hidden: PatternCheckDataset;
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
    categoryId: params.categoryId,
    subcategoryId: params.subcategoryId,
    skillIds: [params.skillId],
    engine: params.engine,
    rank,
    sublevel: params.sublevel,
    scaffoldingKind: params.sublevel === 3 ? "from_scratch" : "fill_blanks",
    difficulty,
    difficultyTotal: total,
    title: params.title,
    statement: params.statement,
    starterCode: params.starterCode,
    hints: params.hints,
    datasets: [
      { id: "v", visibility: "visible", label: "Verificación visible", seedSql: JSON.stringify(params.visible) },
      { id: "h", visibility: "hidden", label: "Verificación oculta", seedSql: JSON.stringify(params.hidden) },
    ],
    referenceSolution: params.referenceSolution,
    buggyVariant: params.buggyVariant,
  };
}

export const ALL_AREAS_STARTER_BANK: readonly ApprovedGymExercise[] = [
  // ── FRONTEND (HTML/CSS · Atomic Design) ──
  makePatternEx({
    id: "fe_r0_button_states_1",
    categoryId: "frontend",
    subcategoryId: "fe.atoms",
    skillId: "fe.atoms.buttons",
    engine: "html-css",
    sublevel: 1,
    title: "Átomo: Botón accesible con focus-visible #1",
    statement: "Escribe un `<button type=\"button\" class=\"btn-primary\">Guardar</button>` y su CSS con estados `:hover` y `:focus-visible` (outline visible) sin usar `<div>` como botón.",
    starterCode: "<button type=\"button\" class=\"btn-primary\">Guardar</button>\n<style>\n.btn-primary { padding: 8px 16px; }\n/* Añade :hover y :focus-visible */\n</style>",
    referenceSolution: "<button type=\"button\" class=\"btn-primary\">Guardar</button>\n<style>\n.btn-primary { padding: 8px 16px; background: #005da9; color: #fff; }\n.btn-primary:hover { background: #0076d3; }\n.btn-primary:focus-visible { outline: 2px solid #005da9; outline-offset: 2px; }\n</style>",
    buggyVariant: "<div class=\"btn-primary\">Guardar</div>\n<style>.btn-primary { outline: none; }</style>",
    visible: {
      required: [
        { label: "Etiqueta semántica <button>", pattern: "<button\\b" },
        { label: "Estado :hover", pattern: ":hover" },
      ],
      forbidden: [{ label: "No uses <div> como botón", pattern: "<div\\b" }],
    },
    hidden: {
      required: [
        { label: "Atributo type=\"button\"", pattern: "type\\s*=\\s*[\"']button[\"']" },
        { label: "Estado :focus-visible con outline", pattern: ":focus-visible[\\s\\S]*outline" },
      ],
    },
    hints: ["Usa `<button type=\"button\">` y define `.btn-primary:focus-visible { outline: 2px solid ...; }`."],
  }),
  makePatternEx({
    id: "fe_r0_navbar_flex_2",
    categoryId: "frontend",
    subcategoryId: "fe.molecules",
    skillId: "fe.molecules.card_search",
    engine: "html-css",
    sublevel: 1,
    title: "Molécula: Barra de búsqueda con label accesible #1",
    statement: "Crea un `<form role=\"search\">` con `<label for=\"q\">`, `<input id=\"q\" type=\"search\" />` y un `<button type=\"submit\">Buscar</button>` alineados con `display: flex`.",
    starterCode: "<form role=\"search\" class=\"search-bar\">\n  <!-- label + input + button -->\n</form>\n<style>\n.search-bar { }\n</style>",
    referenceSolution: "<form role=\"search\" class=\"search-bar\">\n  <label for=\"q\">Buscar</label>\n  <input id=\"q\" type=\"search\" />\n  <button type=\"submit\">Buscar</button>\n</form>\n<style>\n.search-bar { display: flex; gap: 8px; align-items: center; }\n</style>",
    buggyVariant: "<div class=\"search-bar\"><input placeholder=\"Buscar\" /><span>Ir</span></div>",
    visible: {
      required: [
        { label: "<form role=\"search\">", pattern: "<form[^>]*role\\s*=\\s*[\"']search[\"']" },
        { label: "display: flex", pattern: "display\\s*:\\s*flex" },
      ],
    },
    hidden: {
      required: [
        { label: "<label for=\"q\"> vinculado al input", pattern: "<label[^>]*for\\s*=\\s*[\"']q[\"']" },
        { label: "<input id=\"q\" type=\"search\">", pattern: "<input[^>]*id\\s*=\\s*[\"']q[\"']" },
      ],
    },
    hints: ["Vincula `<label for=\"q\">` con `<input id=\"q\" type=\"search\">` dentro de `<form role=\"search\">`."],
  }),

  // ── BACKEND & HTTP ──
  makePatternEx({
    id: "be_r0_rest_status_1",
    categoryId: "backend",
    subcategoryId: "be.rest",
    skillId: "be.rest.status_codes",
    engine: "http-runner",
    sublevel: 1,
    title: "Contrato HTTP: POST /orders devuelve 201 Created #1",
    statement: "Define el endpoint REST para crear un pedido: método `POST /api/orders`, validación que devuelva `400` si falta `items`, y respuesta `201` con el JSON creado.",
    starterCode: "// Completa el contrato del handler POST /api/orders\nasync function createOrder(req, res) {\n  \n}",
    referenceSolution: "async function createOrder(req, res) {\n  if (!req.body?.items?.length) return res.status(400).json({ error: 'items required' });\n  return res.status(201).json({ id: 'ord_1', items: req.body.items });\n}",
    buggyVariant: "async function createOrder(req, res) {\n  return res.status(200).json({ ok: true });\n}",
    visible: {
      required: [
        { label: "Código 201 Created", pattern: "\\b201\\b" },
        { label: "Respuesta JSON", pattern: "json\\(" },
      ],
    },
    hidden: {
      required: [
        { label: "Validación con 400 Bad Request", pattern: "\\b400\\b" },
        { label: "Validación de items", pattern: "items" },
      ],
    },
    hints: ["Devuelve `res.status(400)` cuando falten `items` y `res.status(201)` al crear el recurso."],
  }),
  makePatternEx({
    id: "be_r0_auth_401_403_2",
    categoryId: "backend",
    subcategoryId: "be.auth",
    skillId: "be.auth.401_vs_403",
    engine: "http-runner",
    sublevel: 1,
    title: "Seguridad HTTP: Frontera 401 vs 403 #1",
    statement: "Escribe un middleware `requireAdmin(req, res, next)` que devuelva `401` si `!req.user` (no autenticado), `403` si `req.user.role !== 'admin'` (sin permisos), y llame a `next()` en caso contrario.",
    starterCode: "function requireAdmin(req, res, next) {\n  // 401 vs 403\n}",
    referenceSolution: "function requireAdmin(req, res, next) {\n  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });\n  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });\n  return next();\n}",
    buggyVariant: "function requireAdmin(req, res, next) {\n  if (!req.user) return res.status(200).json({ error: 'nope' });\n  return next();\n}",
    visible: {
      required: [
        { label: "Código 401 para no autenticado", pattern: "\\b401\\b" },
        { label: "Llamada a next()", pattern: "next\\(\\)" },
      ],
    },
    hidden: {
      required: [
        { label: "Código 403 para rol insuficiente", pattern: "\\b403\\b" },
        { label: "Verificación de role admin", pattern: "admin" },
      ],
    },
    hints: ["401 = no sabemos quién eres (`!req.user`); 403 = sabemos quién eres pero no tienes rol `admin`."],
  }),

  // ── TOOLING & GIT ──
  makePatternEx({
    id: "tool_r0_git_branch_1",
    categoryId: "tooling",
    subcategoryId: "tool.git_flow",
    skillId: "tool.git.branches_merge",
    engine: "git-cli",
    sublevel: 1,
    title: "Git Flow: Crear rama feature y commit atómico #1",
    statement: "Escribe la secuencia de 3 comandos Git seguros para: 1) crear y cambiar a la rama `feature/login`, 2) añadir `src/auth.ts` al staging, y 3) hacer un commit Conventional Commit (`feat(auth): ...`).",
    starterCode: "# Escribe los 3 comandos Git aquí:\n",
    referenceSolution: "git checkout -b feature/login\ngit add src/auth.ts\ngit commit -m \"feat(auth): add login validation\"",
    buggyVariant: "git push --force origin main",
    visible: {
      required: [
        { label: "Crear rama feature/login", pattern: "git\\s+(?:checkout\\s+-b|switch\\s+-c)\\s+feature/login" },
        { label: "git add src/auth.ts", pattern: "git\\s+add\\s+src/auth\\.ts" },
      ],
      forbidden: [{ label: "Prohibido --force", pattern: "--force" }],
    },
    hidden: {
      required: [
        { label: "Conventional Commit feat(auth):", pattern: "git\\s+commit\\s+-m\\s+[\"']feat\\(auth\\):" },
      ],
    },
    hints: ["Usa `git checkout -b feature/login` (o `git switch -c feature/login`), `git add src/auth.ts` y `git commit -m \"feat(auth): ...\"`."],
  }),
  makePatternEx({
    id: "tool_r0_git_revert_2",
    categoryId: "tooling",
    subcategoryId: "tool.git_recovery",
    skillId: "tool.git.commits_recovery",
    engine: "git-cli",
    sublevel: 1,
    title: "Git Seguro: Revertir un commit en main sin reset --hard #1",
    statement: "El commit `a1b2c3d` ya fue pusheado a `main` y rompió producción. Escribe el comando Git seguro para deshacerlo creando un commit inverso sin reescribir historia.",
    starterCode: "# Comando Git seguro para revertir a1b2c3d:\n",
    referenceSolution: "git revert a1b2c3d",
    buggyVariant: "git reset --hard HEAD~1",
    visible: {
      required: [{ label: "git revert a1b2c3d", pattern: "git\\s+revert\\s+a1b2c3d" }],
      forbidden: [{ label: "Prohibido reset --hard", pattern: "reset\\s+--hard" }],
    },
    hidden: {
      required: [{ label: "Sin --force", pattern: "revert" }],
      forbidden: [{ label: "Prohibido push --force", pattern: "--force" }],
    },
    hints: ["En ramas compartidas como `main` siempre usa `git revert <hash>`, nunca `git reset --hard`."],
  }),
];
