/**
 * Approved Vertical-Slice Bank for Databases / SQL (R0–R2):
 * Exact count per Plan v3.1:
 * - R0 (4 skills × 3 sublevels × 3 exercises = 36)
 * - R1 (3 skills × 3 sublevels × 3 exercises = 27)
 * - R2 (3 skills × 3 sublevels × 4 exercises = 36)
 * Total = 99 unique deterministic exercises, EVERY ONE with >= 2 datasets (1 visible + 1 hidden),
 * verified referenceSolution, failing buggyVariant, and 5-dimension DifficultyRubricScore.
 *
 * Also provides Cross-Skill Phase Exam exercises & Placement Exam pool.
 */

import {
  scoreDifficulty,
  type ApprovedGymExercise,
  type DeterministicDataset,
  type DifficultyRubricScore,
  type GymRankId,
  type GymSublevel,
  type ScaffoldingKind,
} from "./skillGymV3";

interface DomainPack {
  key: string;
  label: string;
  table: string;
  parentTable: string;
  itemCol: string;
  numCol: string;
  statusCol: string;
  statusVal: string;
  altStatus: string;
  threshold: number;
  vRows: Array<[number, string, number | null, string]>;
  hRows: Array<[number, string, number | null, string]>;
}

const DOMAIN_PACKS: readonly DomainPack[] = [
  {
    key: "orders",
    label: "Pedidos de tienda",
    table: "orders",
    parentTable: "customers",
    itemCol: "code",
    numCol: "amount",
    statusCol: "status",
    statusVal: "paid",
    altStatus: "refunded",
    threshold: 50,
    vRows: [
      [1, "ORD-1", 120, "paid"],
      [2, "ORD-2", 35, "paid"],
      [3, "ORD-3", 90, "refunded"],
      [4, "ORD-4", null, "paid"],
    ],
    hRows: [
      [10, "ORD-10", 210, "paid"],
      [11, "ORD-11", 50, "paid"],
      [12, "ORD-12", 45, "paid"],
      [13, "ORD-13", 300, "refunded"],
      [14, "ORD-14", null, "paid"],
    ],
  },
  {
    key: "tickets",
    label: "Tickets de soporte",
    table: "tickets",
    parentTable: "agents",
    itemCol: "code",
    numCol: "minutes",
    statusCol: "state",
    statusVal: "open",
    altStatus: "closed",
    threshold: 30,
    vRows: [
      [1, "TK-1", 45, "open"],
      [2, "TK-2", 15, "open"],
      [3, "TK-3", 80, "closed"],
      [4, "TK-4", null, "open"],
    ],
    hRows: [
      [10, "TK-10", 90, "open"],
      [11, "TK-11", 30, "open"],
      [12, "TK-12", 10, "open"],
      [13, "TK-13", 60, "closed"],
      [14, "TK-14", null, "open"],
    ],
  },
  {
    key: "invoices",
    label: "Facturas SaaS",
    table: "invoices",
    parentTable: "accounts",
    itemCol: "code",
    numCol: "cents",
    statusCol: "state",
    statusVal: "settled",
    altStatus: "void",
    threshold: 100,
    vRows: [
      [1, "INV-1", 250, "settled"],
      [2, "INV-2", 75, "settled"],
      [3, "INV-3", 400, "void"],
      [4, "INV-4", null, "settled"],
    ],
    hRows: [
      [10, "INV-10", 500, "settled"],
      [11, "INV-11", 100, "settled"],
      [12, "INV-12", 60, "settled"],
      [13, "INV-13", 900, "void"],
      [14, "INV-14", null, "settled"],
    ],
  },
  {
    key: "shipments",
    label: "Envíos de almacén",
    table: "shipments",
    parentTable: "warehouses",
    itemCol: "code",
    numCol: "weight",
    statusCol: "state",
    statusVal: "shipped",
    altStatus: "held",
    threshold: 20,
    vRows: [
      [1, "SH-1", 42, "shipped"],
      [2, "SH-2", 12, "shipped"],
      [3, "SH-3", 65, "held"],
      [4, "SH-4", null, "shipped"],
    ],
    hRows: [
      [10, "SH-10", 88, "shipped"],
      [11, "SH-11", 20, "shipped"],
      [12, "SH-12", 5, "shipped"],
      [13, "SH-13", 95, "held"],
      [14, "SH-14", null, "shipped"],
    ],
  },
];

function seedTable(pack: DomainPack, rows: Array<[number, string, number | null, string]>): string {
  const vals = rows
    .map(([id, code, num, st]) => `(${id}, '${code}', ${num === null ? "NULL" : num}, '${st}')`)
    .join(", ");
  return `CREATE TABLE ${pack.table} (id INT PRIMARY KEY, ${pack.itemCol} TEXT NOT NULL, ${pack.numCol} INT, ${pack.statusCol} TEXT NOT NULL);\nINSERT INTO ${pack.table} VALUES ${vals};`;
}

function seedJoinTables(pack: DomainPack, hidden: boolean): string {
  const parents = hidden
    ? `(1,'Ana'),(2,'Luis'),(3,'Mia'),(4,'Nora')`
    : `(1,'Ana'),(2,'Luis'),(3,'Mia')`;
  const children = hidden
    ? `(10,1,${pack.threshold * 3},'${pack.statusVal}'),(11,1,${pack.threshold},'${pack.statusVal}'),(12,2,${pack.threshold * 2},'${pack.altStatus}'),(13,3,${pack.threshold * 4},'${pack.statusVal}')`
    : `(1,1,${pack.threshold * 2},'${pack.statusVal}'),(2,1,${pack.threshold},'${pack.statusVal}'),(3,2,${pack.threshold},'${pack.altStatus}')`;
  return [
    `CREATE TABLE ${pack.parentTable} (id INT PRIMARY KEY, name TEXT NOT NULL);`,
    `CREATE TABLE ${pack.table} (id INT PRIMARY KEY, parent_id INT REFERENCES ${pack.parentTable}(id), ${pack.numCol} INT, ${pack.statusCol} TEXT NOT NULL);`,
    `INSERT INTO ${pack.parentTable} VALUES ${parents};`,
    `INSERT INTO ${pack.table} VALUES ${children};`,
  ].join("\n");
}

function makeEx(params: {
  id: string;
  subcategoryId: string;
  skillId: string;
  sublevel: GymSublevel;
  difficulty: DifficultyRubricScore;
  scaffoldingKind: ScaffoldingKind;
  title: string;
  statement: string;
  starterCode: string;
  referenceSolution: string;
  buggyVariant: string;
  datasets: DeterministicDataset[];
  hints: string[];
}): ApprovedGymExercise {
  const { total, rank } = scoreDifficulty(params.difficulty);
  return {
    id: params.id,
    fingerprintKey: `databases::pglite::${params.skillId}::${params.id}`,
    categoryId: "databases",
    subcategoryId: params.subcategoryId,
    skillIds: [params.skillId],
    engine: "pglite",
    difficulty: params.difficulty,
    difficultyTotal: total,
    rank,
    sublevel: params.sublevel,
    scaffoldingKind: params.scaffoldingKind,
    title: params.title,
    statement: params.statement,
    starterCode: params.starterCode,
    referenceSolution: params.referenceSolution,
    buggyVariant: params.buggyVariant,
    datasets: params.datasets,
    hints: params.hints,
  };
}

function buildSqlVerticalSliceBank(): ApprovedGymExercise[] {
  const out: ApprovedGymExercise[] = [];

  // =========================================================================
  // R0 (4 skills × 3 sublevels × 5 exercises = 60 exercises — NO giveaway 1-word blanks!)
  // =========================================================================
  const r0Diff = (sub: GymSublevel): DifficultyRubricScore => ({
    conceptsCombined: 1,
    solutionSize: 1,
    edgeCases: sub >= 2 ? 2 : 1,
    scaffolding: sub === 3 ? 3 : 2,
    ambiguity: 1,
  });

  // 1) db.sql.select_where (15 exercises)
  for (let i = 0; i < 15; i++) {
    const sub = ((Math.floor(i / 5) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    const minVal = pack.threshold + (i % 4) * 5;
    const expected = (rows: DomainPack["vRows"]) =>
      rows
        .filter(([, , num, st]) => st === pack.statusVal && num !== null && num >= minVal)
        .map(([id, code, num]) => ({ id, [pack.itemCol]: code, [pack.numCol]: num }));

    out.push(
      makeEx({
        id: `sql_r0_select_where_${i + 1}`,
        subcategoryId: "db.filtering",
        skillId: "db.sql.select_where",
        sublevel: sub,
        difficulty: r0Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `Filtro WHERE compuesto en ${pack.label} #${i + 1}`,
        statement: `Escribe desde cero una consulta que devuelva id, ${pack.itemCol} y ${pack.numCol} de la tabla ${pack.table} donde ${pack.statusCol} = '${pack.statusVal}' y ${pack.numCol} >= ${minVal} (excluyendo NULL).`,
        starterCode: `-- Tabla: ${pack.table}(id, ${pack.itemCol}, ${pack.numCol}, ${pack.statusCol})\n-- Escribe tu consulta SELECT completa aquí:\n`,
        referenceSolution: `SELECT id, ${pack.itemCol}, ${pack.numCol} FROM ${pack.table} WHERE ${pack.statusCol} = '${pack.statusVal}' AND ${pack.numCol} >= ${minVal};`,
        buggyVariant: `SELECT id, ${pack.itemCol}, ${pack.numCol} FROM ${pack.table} WHERE ${pack.statusCol} = '${pack.statusVal}' OR ${pack.numCol} >= ${minVal};`,
        datasets: [
          { id: "v", visibility: "visible", label: "Dataset visible", seedSql: seedTable(pack, pack.vRows), expectedRows: expected(pack.vRows) },
          { id: "h", visibility: "hidden", label: "Dataset oculto", seedSql: seedTable(pack, pack.hRows), expectedRows: expected(pack.hRows) },
        ],
        hints: [`Usa SELECT id, ${pack.itemCol}, ${pack.numCol} FROM ${pack.table} WHERE ...`, `Combina ambas condiciones con AND.`],
      }),
    );
  }

  // 2) db.sql.order_limit (15 exercises)
  for (let i = 0; i < 15; i++) {
    const sub = ((Math.floor(i / 5) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    const lim = (i % 3) + 1;
    const expected = (rows: DomainPack["vRows"]) =>
      rows
        .filter(([, , num]) => num !== null)
        .sort((a, b) => (b[2]! - a[2]!) || (a[0] - b[0]))
        .slice(0, lim)
        .map(([id, code, num]) => ({ id, [pack.itemCol]: code, [pack.numCol]: num }));

    out.push(
      makeEx({
        id: `sql_r0_order_limit_${i + 1}`,
        subcategoryId: "db.ordering_agg",
        skillId: "db.sql.order_limit",
        sublevel: sub,
        difficulty: r0Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `Top ${lim} determinista en ${pack.label} #${i + 1}`,
        statement: `Obtén los ${lim} registros con mayor ${pack.numCol} (excluyendo NULL) de ${pack.table}, desempatando por id ASC.`,
        starterCode: `-- Tabla: ${pack.table}(id, ${pack.itemCol}, ${pack.numCol}, ${pack.statusCol})\n-- Escribe tu consulta con WHERE, ORDER BY y LIMIT:\n`,
        referenceSolution: `SELECT id, ${pack.itemCol}, ${pack.numCol} FROM ${pack.table} WHERE ${pack.numCol} IS NOT NULL ORDER BY ${pack.numCol} DESC, id ASC LIMIT ${lim};`,
        buggyVariant: `SELECT id, ${pack.itemCol}, ${pack.numCol} FROM ${pack.table} WHERE ${pack.numCol} IS NOT NULL ORDER BY ${pack.numCol} ASC LIMIT ${lim};`,
        datasets: [
          { id: "v", visibility: "visible", label: "Dataset visible", seedSql: seedTable(pack, pack.vRows), expectedRows: expected(pack.vRows), orderSensitive: true },
          { id: "h", visibility: "hidden", label: "Dataset oculto", seedSql: seedTable(pack, pack.hRows), expectedRows: expected(pack.hRows), orderSensitive: true },
        ],
        hints: [`Filtra ${pack.numCol} IS NOT NULL.`, `Ordena por ${pack.numCol} DESC, id ASC y usa LIMIT ${lim}.`],
      }),
    );
  }

  // 3) db.sql.null_coalesce (15 exercises)
  for (let i = 0; i < 15; i++) {
    const sub = ((Math.floor(i / 5) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    const fallback = (i % 4) * 5;
    const expected = (rows: DomainPack["vRows"]) =>
      rows
        .filter(([, , , st]) => st === pack.statusVal)
        .sort((a, b) => a[0] - b[0])
        .map(([id, , num]) => ({ id, safe_val: num ?? fallback }));

    out.push(
      makeEx({
        id: `sql_r0_null_coalesce_${i + 1}`,
        subcategoryId: "db.filtering",
        skillId: "db.sql.null_coalesce",
        sublevel: sub,
        difficulty: r0Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `COALESCE sobre NULL en ${pack.label} #${i + 1}`,
        statement: `Lista id y ${pack.numCol} (alias safe_val) de ${pack.table} con ${pack.statusCol} = '${pack.statusVal}', reemplazando NULL por ${fallback}. Ordena por id ASC.`,
        starterCode: `-- Tabla: ${pack.table}(id, ${pack.itemCol}, ${pack.numCol}, ${pack.statusCol})\n-- Usa COALESCE y ordena por id ASC:\n`,
        referenceSolution: `SELECT id, COALESCE(${pack.numCol}, ${fallback}) AS safe_val FROM ${pack.table} WHERE ${pack.statusCol} = '${pack.statusVal}' ORDER BY id ASC;`,
        buggyVariant: `SELECT id, ${pack.numCol} AS safe_val FROM ${pack.table} WHERE ${pack.statusCol} = '${pack.statusVal}' ORDER BY id ASC;`,
        datasets: [
          { id: "v", visibility: "visible", label: "Dataset visible", seedSql: seedTable(pack, pack.vRows), expectedRows: expected(pack.vRows), orderSensitive: true },
          { id: "h", visibility: "hidden", label: "Dataset oculto", seedSql: seedTable(pack, pack.hRows), expectedRows: expected(pack.hRows), orderSensitive: true },
        ],
        hints: [`Usa COALESCE(${pack.numCol}, ${fallback}) AS safe_val.`],
      }),
    );
  }

  // 4) db.sql.aggregates_basic (15 exercises)
  for (let i = 0; i < 15; i++) {
    const sub = ((Math.floor(i / 5) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    const expected = (rows: DomainPack["vRows"]) => {
      const filtered = rows.filter(([, , , st]) => st === pack.statusVal);
      const total = filtered.reduce((acc, r) => acc + (r[2] ?? 0), 0);
      return [{ total_rows: filtered.length, total_sum: total }];
    };

    out.push(
      makeEx({
        id: `sql_r0_aggregates_${i + 1}`,
        subcategoryId: "db.ordering_agg",
        skillId: "db.sql.aggregates_basic",
        sublevel: sub,
        difficulty: r0Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `COUNT y SUM en ${pack.label} #${i + 1}`,
        statement: `Calcula total_rows (COUNT(*)) y total_sum (COALESCE(SUM(${pack.numCol}), 0)) en ${pack.table} para ${pack.statusCol} = '${pack.statusVal}'.`,
        starterCode: `-- Tabla: ${pack.table}(id, ${pack.itemCol}, ${pack.numCol}, ${pack.statusCol})\n-- Escribe tu consulta de agregación aquí:\n`,
        referenceSolution: `SELECT COUNT(*) AS total_rows, COALESCE(SUM(${pack.numCol}), 0) AS total_sum FROM ${pack.table} WHERE ${pack.statusCol} = '${pack.statusVal}';`,
        buggyVariant: `SELECT COUNT(${pack.numCol}) AS total_rows, SUM(${pack.numCol}) AS total_sum FROM ${pack.table} WHERE ${pack.statusCol} = '${pack.statusVal}';`,
        datasets: [
          { id: "v", visibility: "visible", label: "Dataset visible", seedSql: seedTable(pack, pack.vRows), expectedRows: expected(pack.vRows) },
          { id: "h", visibility: "hidden", label: "Dataset oculto", seedSql: seedTable(pack, pack.hRows), expectedRows: expected(pack.hRows) },
        ],
        hints: [`COUNT(*) cuenta todas las filas, incluyendo aquellas donde ${pack.numCol} es NULL.`],
      }),
    );
  }

  // =========================================================================
  // R1 (3 skills × 3 sublevels × 5 exercises = 45 exercises)
  // =========================================================================
  const r1Diff = (sub: GymSublevel): DifficultyRubricScore => ({
    conceptsCombined: 2,
    solutionSize: 2,
    edgeCases: 2,
    scaffolding: sub === 1 ? 3 : 4,
    ambiguity: sub === 3 ? 2 : 1,
  });

  // 5) db.sql.inner_join (15 exercises)
  for (let i = 0; i < 15; i++) {
    const sub = ((Math.floor(i / 5) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    out.push(
      makeEx({
        id: `sql_r1_inner_join_${i + 1}`,
        subcategoryId: "db.joins",
        skillId: "db.sql.inner_join",
        sublevel: sub,
        difficulty: r1Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `INNER JOIN ${pack.parentTable} × ${pack.table} #${i + 1}`,
        statement: `Devuelve name (de ${pack.parentTable}) y ${pack.numCol} (de ${pack.table}) solo para registros con ${pack.statusCol} = '${pack.statusVal}'. Ordena por name ASC, ${pack.numCol} DESC.`,
        starterCode: `-- Tablas: ${pack.parentTable}(id, name) y ${pack.table}(id, parent_id, ${pack.numCol}, ${pack.statusCol})\n`,
        referenceSolution: `SELECT p.name, c.${pack.numCol} FROM ${pack.parentTable} p INNER JOIN ${pack.table} c ON c.parent_id = p.id WHERE c.${pack.statusCol} = '${pack.statusVal}' ORDER BY p.name ASC, c.${pack.numCol} DESC;`,
        buggyVariant: `SELECT p.name, c.${pack.numCol} FROM ${pack.parentTable} p INNER JOIN ${pack.table} c ON c.parent_id = p.id ORDER BY p.name ASC, c.${pack.numCol} DESC;`,
        datasets: [
          {
            id: "v",
            visibility: "visible",
            label: "Dataset visible",
            seedSql: seedJoinTables(pack, false),
            expectedRows: [
              { name: "Ana", [pack.numCol]: pack.threshold * 2 },
              { name: "Ana", [pack.numCol]: pack.threshold },
            ],
            orderSensitive: true,
          },
          {
            id: "h",
            visibility: "hidden",
            label: "Dataset oculto",
            seedSql: seedJoinTables(pack, true),
            expectedRows: [
              { name: "Ana", [pack.numCol]: pack.threshold * 3 },
              { name: "Ana", [pack.numCol]: pack.threshold },
              { name: "Mia", [pack.numCol]: pack.threshold * 4 },
            ],
            orderSensitive: true,
          },
        ],
        hints: [`Une c.parent_id = p.id y filtra c.${pack.statusCol} = '${pack.statusVal}'.`],
      }),
    );
  }

  // 6) db.sql.left_join_null (15 exercises)
  for (let i = 0; i < 15; i++) {
    const sub = ((Math.floor(i / 5) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    out.push(
      makeEx({
        id: `sql_r1_left_join_null_${i + 1}`,
        subcategoryId: "db.joins",
        skillId: "db.sql.left_join_null",
        sublevel: sub,
        difficulty: r1Diff(sub),
        scaffoldingKind: sub === 2 ? "bug_hunt" : "from_scratch",
        title: `LEFT JOIN + COALESCE en ${pack.parentTable} #${i + 1}`,
        statement: `Lista TODOS los ${pack.parentTable} (name) y el total de ${pack.numCol} con ${pack.statusCol} = '${pack.statusVal}' (alias total, 0 si no tiene). Ordena por name ASC.`,
        starterCode: `-- Tablas: ${pack.parentTable}(id, name) y ${pack.table}(id, parent_id, ${pack.numCol}, ${pack.statusCol})\n`,
        referenceSolution: `SELECT p.name, COALESCE(SUM(c.${pack.numCol}), 0) AS total FROM ${pack.parentTable} p LEFT JOIN ${pack.table} c ON c.parent_id = p.id AND c.${pack.statusCol} = '${pack.statusVal}' GROUP BY p.id, p.name ORDER BY p.name ASC;`,
        buggyVariant: `SELECT p.name, COALESCE(SUM(c.${pack.numCol}), 0) AS total FROM ${pack.parentTable} p LEFT JOIN ${pack.table} c ON c.parent_id = p.id WHERE c.${pack.statusCol} = '${pack.statusVal}' GROUP BY p.id, p.name ORDER BY p.name ASC;`,
        datasets: [
          {
            id: "v",
            visibility: "visible",
            label: "Dataset visible",
            seedSql: seedJoinTables(pack, false),
            expectedRows: [
              { name: "Ana", total: pack.threshold * 3 },
              { name: "Luis", total: 0 },
              { name: "Mia", total: 0 },
            ],
            orderSensitive: true,
          },
          {
            id: "h",
            visibility: "hidden",
            label: "Dataset oculto",
            seedSql: seedJoinTables(pack, true),
            expectedRows: [
              { name: "Ana", total: pack.threshold * 4 },
              { name: "Luis", total: 0 },
              { name: "Mia", total: pack.threshold * 4 },
              { name: "Nora", total: 0 },
            ],
            orderSensitive: true,
          },
        ],
        hints: [`Coloca c.${pack.statusCol} = '${pack.statusVal}' dentro del ON del LEFT JOIN, no en WHERE.`],
      }),
    );
  }

  // 7) db.sql.group_by_having (15 exercises)
  for (let i = 0; i < 15; i++) {
    const sub = ((Math.floor(i / 5) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    const minSum = pack.threshold * 2;
    out.push(
      makeEx({
        id: `sql_r1_group_having_${i + 1}`,
        subcategoryId: "db.ordering_agg",
        skillId: "db.sql.group_by_having",
        sublevel: sub,
        difficulty: r1Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `GROUP BY + HAVING (>= ${minSum}) en ${pack.label} #${i + 1}`,
        statement: `Agrupa ${pack.table} por ${pack.statusCol} y devuelve ${pack.statusCol} y SUM(${pack.numCol}) AS total solo para grupos con total >= ${minSum}. Ordena por total DESC.`,
        starterCode: `-- Tabla: ${pack.table}(id, ${pack.itemCol}, ${pack.numCol}, ${pack.statusCol})\n`,
        referenceSolution: `SELECT ${pack.statusCol}, SUM(${pack.numCol}) AS total FROM ${pack.table} GROUP BY ${pack.statusCol} HAVING SUM(${pack.numCol}) >= ${minSum} ORDER BY total DESC;`,
        buggyVariant: `SELECT ${pack.statusCol}, SUM(${pack.numCol}) AS total FROM ${pack.table} WHERE ${pack.numCol} >= ${minSum} GROUP BY ${pack.statusCol} ORDER BY total DESC;`,
        datasets: [
          {
            id: "v",
            visibility: "visible",
            label: "Dataset visible",
            seedSql: seedTable(pack, pack.vRows),
            expectedRows: (() => {
              const g = new Map<string, number>();
              for (const [, , n, st] of pack.vRows) g.set(st, (g.get(st) ?? 0) + (n ?? 0));
              return [...g.entries()]
                .filter(([, s]) => s >= minSum)
                .sort((a, b) => b[1] - a[1])
                .map(([st, total]) => ({ [pack.statusCol]: st, total }));
            })(),
            orderSensitive: true,
          },
          {
            id: "h",
            visibility: "hidden",
            label: "Dataset oculto",
            seedSql: seedTable(pack, pack.hRows),
            expectedRows: (() => {
              const g = new Map<string, number>();
              for (const [, , n, st] of pack.hRows) g.set(st, (g.get(st) ?? 0) + (n ?? 0));
              return [...g.entries()]
                .filter(([, s]) => s >= minSum)
                .sort((a, b) => b[1] - a[1])
                .map(([st, total]) => ({ [pack.statusCol]: st, total }));
            })(),
            orderSensitive: true,
          },
        ],
        hints: [`WHERE filtra filas antes de agrupar; HAVING filtra grupos agregados.`],
      }),
    );
  }

  // =========================================================================
  // R2 (3 skills × 3 sublevels × 6 exercises = 54 exercises)
  // =========================================================================
  const r2Diff = (sub: GymSublevel): DifficultyRubricScore => ({
    conceptsCombined: 3,
    solutionSize: 3,
    edgeCases: 3,
    scaffolding: 4,
    ambiguity: sub === 3 ? 3 : 2,
  });

  // 8) db.sql.multi_join_dedup (18 exercises)
  for (let i = 0; i < 18; i++) {
    const sub = ((Math.floor(i / 6) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    const mult = (i % 3) + 1;
    const makeMultiSeed = (hidden: boolean) => [
      `CREATE TABLE users (id INT PRIMARY KEY, name TEXT NOT NULL);`,
      `CREATE TABLE ${pack.table} (id INT PRIMARY KEY, user_id INT REFERENCES users(id), ${pack.numCol} INT NOT NULL);`,
      `CREATE TABLE notes (id INT PRIMARY KEY, user_id INT REFERENCES users(id), body TEXT);`,
      `INSERT INTO users VALUES (1,'Ana'),(2,'Luis')${hidden ? ",(3,'Mia')" : ""};`,
      `INSERT INTO ${pack.table} VALUES (1,1,${100 * mult}),(2,2,${50 * mult})${hidden ? `,(3,3,${200 * mult})` : ""};`,
      `INSERT INTO notes VALUES (1,1,'a'),(2,1,'b'),(3,1,'c'),(4,2,'d');`,
    ].join("\n");

    out.push(
      makeEx({
        id: `sql_r2_multi_join_dedup_${i + 1}`,
        subcategoryId: "db.joins",
        skillId: "db.sql.multi_join_dedup",
        sublevel: sub,
        difficulty: r2Diff(sub),
        scaffoldingKind: sub === 2 ? "bug_hunt" : "from_scratch",
        title: `Multi-JOIN sin multiplicar totales (${pack.label}) #${i + 1}`,
        statement: `Devuelve name, total_${pack.numCol} (suma real de ${pack.table}) y note_count (cantidad de notas en notes) por usuario sin multiplicar totales por el producto cartesiano. Ordena por name ASC.`,
        starterCode: `-- Tablas: users(id, name), ${pack.table}(id, user_id, ${pack.numCol}), notes(id, user_id, body)\n`,
        referenceSolution: `WITH t_agg AS (SELECT user_id, COALESCE(SUM(${pack.numCol}), 0) AS total_${pack.numCol} FROM ${pack.table} GROUP BY user_id), n_agg AS (SELECT user_id, COUNT(*) AS note_count FROM notes GROUP BY user_id) SELECT u.name, COALESCE(t.total_${pack.numCol}, 0) AS total_${pack.numCol}, COALESCE(n.note_count, 0) AS note_count FROM users u LEFT JOIN t_agg t ON t.user_id = u.id LEFT JOIN n_agg n ON n.user_id = u.id ORDER BY u.name ASC;`,
        buggyVariant: `SELECT u.name, COALESCE(SUM(t.${pack.numCol}), 0) AS total_${pack.numCol}, COUNT(n.id) AS note_count FROM users u LEFT JOIN ${pack.table} t ON t.user_id = u.id LEFT JOIN notes n ON n.user_id = u.id GROUP BY u.id, u.name ORDER BY u.name ASC;`,
        datasets: [
          {
            id: "v",
            visibility: "visible",
            label: "Dataset visible",
            seedSql: makeMultiSeed(false),
            expectedRows: [
              { name: "Ana", [`total_${pack.numCol}`]: 100 * mult, note_count: 3 },
              { name: "Luis", [`total_${pack.numCol}`]: 50 * mult, note_count: 1 },
            ],
            orderSensitive: true,
          },
          {
            id: "h",
            visibility: "hidden",
            label: "Dataset oculto",
            seedSql: makeMultiSeed(true),
            expectedRows: [
              { name: "Ana", [`total_${pack.numCol}`]: 100 * mult, note_count: 3 },
              { name: "Luis", [`total_${pack.numCol}`]: 50 * mult, note_count: 1 },
              { name: "Mia", [`total_${pack.numCol}`]: 200 * mult, note_count: 0 },
            ],
            orderSensitive: true,
          },
        ],
        hints: [`Pre-agrega cada tabla hija en su propio CTE antes de unir con users.`],
      }),
    );
  }

  // 9) db.sql.subqueries_cte (18 exercises)
  for (let i = 0; i < 18; i++) {
    const sub = ((Math.floor(i / 6) + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    const expectedAboveAvg = (rows: DomainPack["vRows"]) => {
      const nums = rows.filter((r) => r[2] !== null).map((r) => r[2]!);
      const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
      return rows
        .filter((r) => r[2] !== null && r[2]! > avg)
        .sort((a, b) => a[0] - b[0])
        .map(([id, code, num]) => ({ id, [pack.itemCol]: code, [pack.numCol]: num }));
    };

    out.push(
      makeEx({
        id: `sql_r2_cte_${i + 1}`,
        subcategoryId: "db.cte_windows",
        skillId: "db.sql.subqueries_cte",
        sublevel: sub,
        difficulty: r2Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `CTE sobre promedio en ${pack.label} #${i + 1}`,
        statement: `Usando un CTE (WITH), devuelve id, ${pack.itemCol} y ${pack.numCol} de ${pack.table} cuyo ${pack.numCol} sea estrictamente mayor al promedio general (ignorando NULL). Ordena por id ASC.`,
        starterCode: `-- Tabla: ${pack.table}(id, ${pack.itemCol}, ${pack.numCol}, ${pack.statusCol})\n`,
        referenceSolution: `WITH stats AS (SELECT AVG(${pack.numCol}) AS avg_val FROM ${pack.table}) SELECT t.id, t.${pack.itemCol}, t.${pack.numCol} FROM ${pack.table} t CROSS JOIN stats s WHERE t.${pack.numCol} > s.avg_val ORDER BY t.id ASC;`,
        buggyVariant: `WITH stats AS (SELECT AVG(${pack.numCol}) AS avg_val FROM ${pack.table}) SELECT t.id, t.${pack.itemCol}, t.${pack.numCol} FROM ${pack.table} t CROSS JOIN stats s WHERE t.${pack.numCol} >= s.avg_val OR t.${pack.numCol} IS NULL ORDER BY t.id ASC;`,
        datasets: [
          { id: "v", visibility: "visible", label: "Dataset visible", seedSql: seedTable(pack, pack.vRows), expectedRows: expectedAboveAvg(pack.vRows), orderSensitive: true },
          { id: "h", visibility: "hidden", label: "Dataset oculto", seedSql: seedTable(pack, pack.hRows), expectedRows: expectedAboveAvg(pack.hRows), orderSensitive: true },
        ],
        hints: [`AVG() ignora NULLs automáticamente; filtra con t.${pack.numCol} > s.avg_val.`],
      }),
    );
  }

  // 10) db.sql.ddl_constraints (18 exercises)
  for (let i = 0; i < 18; i++) {
    const sub = ((Math.floor(i / 6) + 1) as GymSublevel);
    const tbl = `items_c_${i + 1}`;
    const minPrice = (i % 4) + 1;
    out.push(
      makeEx({
        id: `sql_r2_ddl_constraints_${i + 1}`,
        subcategoryId: "db.ddl_integrity",
        skillId: "db.sql.ddl_constraints",
        sublevel: sub,
        difficulty: r2Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `Constraints UNIQUE + CHECK (>= ${minPrice}) #${i + 1}`,
        statement: `Crea la tabla ${tbl} con id INT PRIMARY KEY, sku TEXT NOT NULL UNIQUE, y price INT NOT NULL CHECK (price >= ${minPrice}). Debe rechazar SKUs duplicados y precios menores a ${minPrice}.`,
        starterCode: `-- Escribe el DDL CREATE TABLE ${tbl} completo aquí:\n`,
        referenceSolution: `CREATE TABLE ${tbl} (id INT PRIMARY KEY, sku TEXT NOT NULL UNIQUE, price INT NOT NULL CHECK (price >= ${minPrice}));`,
        buggyVariant: `CREATE TABLE ${tbl} (id INT PRIMARY KEY, sku TEXT, price INT);`,
        datasets: [
          {
            id: "v",
            visibility: "visible",
            label: "Prueba duplicado UNIQUE",
            mustRejectError: true,
            seedSql: `-- PROBE:\nINSERT INTO ${tbl} VALUES (1, 'DUP-1', ${minPrice + 10});\nINSERT INTO ${tbl} VALUES (2, 'DUP-1', ${minPrice + 20});`,
          },
          {
            id: "h",
            visibility: "hidden",
            label: "Prueba CHECK precio inválido",
            mustRejectError: true,
            seedSql: `-- PROBE:\nINSERT INTO ${tbl} VALUES (1, 'OK-1', ${minPrice - 1});`,
          },
        ],
        hints: [`Agrega NOT NULL UNIQUE a sku y CHECK (price >= ${minPrice}) a price.`],
      }),
    );
  }

  // ── R3 · Mid-Junior (Window Functions + EXPLAIN FORMAT JSON) ──
  const r3Diff = (sub: GymSublevel): ApprovedGymExercise["difficulty"] => ({
    conceptsCombined: 4,
    solutionSize: 3,
    edgeCases: sub === 3 ? 4 : 3,
    scaffolding: 4,
    ambiguity: 3,
  });

  // 11) db.sql.window_functions (3 exercises, S1-S3)
  for (let i = 0; i < 3; i++) {
    const sub = ((i + 1) as GymSublevel);
    const pack = DOMAIN_PACKS[i % DOMAIN_PACKS.length]!;
    out.push(
      makeEx({
        id: `sql_r3_window_rank_${i + 1}`,
        subcategoryId: "db.cte_windows",
        skillId: "db.sql.window_functions",
        sublevel: sub,
        difficulty: r3Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `Window Function RANK() OVER en ${pack.label} #${i + 1}`,
        statement: `Devuelve ${pack.itemCol}, ${pack.statusCol}, ${pack.numCol} y RANK() OVER (PARTITION BY ${pack.statusCol} ORDER BY ${pack.numCol} DESC) AS rk de ${pack.table} excluyendo ${pack.numCol} NULL. Ordena por ${pack.statusCol} ASC, rk ASC, ${pack.itemCol} ASC.`,
        starterCode: `-- Tabla: ${pack.table}(id, ${pack.itemCol}, ${pack.numCol}, ${pack.statusCol})\n`,
        referenceSolution: `SELECT ${pack.itemCol}, ${pack.statusCol}, ${pack.numCol}, RANK() OVER (PARTITION BY ${pack.statusCol} ORDER BY ${pack.numCol} DESC) AS rk FROM ${pack.table} WHERE ${pack.numCol} IS NOT NULL ORDER BY ${pack.statusCol} ASC, rk ASC, ${pack.itemCol} ASC;`,
        buggyVariant: `SELECT ${pack.itemCol}, ${pack.statusCol}, ${pack.numCol}, ROW_NUMBER() OVER (ORDER BY ${pack.numCol} DESC) AS rk FROM ${pack.table} WHERE ${pack.numCol} IS NOT NULL ORDER BY ${pack.statusCol} ASC, rk ASC, ${pack.itemCol} ASC;`,
        datasets: [
          {
            id: "v",
            visibility: "visible",
            label: "Dataset visible",
            seedSql: `CREATE TABLE ${pack.table} (id INT PRIMARY KEY, ${pack.itemCol} TEXT, ${pack.numCol} INT, ${pack.statusCol} TEXT); INSERT INTO ${pack.table} VALUES (1, 'A', 100, 's1'), (2, 'B', 100, 's1'), (3, 'C', 60, 's1'), (4, 'D', 90, 's2'), (5, 'E', NULL, 's2');`,
            expectedRows: [
              { [pack.itemCol]: "A", [pack.statusCol]: "s1", [pack.numCol]: 100, rk: 1 },
              { [pack.itemCol]: "B", [pack.statusCol]: "s1", [pack.numCol]: 100, rk: 1 },
              { [pack.itemCol]: "C", [pack.statusCol]: "s1", [pack.numCol]: 60, rk: 3 },
              { [pack.itemCol]: "D", [pack.statusCol]: "s2", [pack.numCol]: 90, rk: 1 },
            ],
            orderSensitive: true,
          },
          {
            id: "h",
            visibility: "hidden",
            label: "Dataset oculto",
            seedSql: `CREATE TABLE ${pack.table} (id INT PRIMARY KEY, ${pack.itemCol} TEXT, ${pack.numCol} INT, ${pack.statusCol} TEXT); INSERT INTO ${pack.table} VALUES (1, 'X', 200, 'g1'), (2, 'Y', 150, 'g1'), (3, 'Z', 150, 'g1'), (4, 'W', 50, 'g2');`,
            expectedRows: [
              { [pack.itemCol]: "X", [pack.statusCol]: "g1", [pack.numCol]: 200, rk: 1 },
              { [pack.itemCol]: "Y", [pack.statusCol]: "g1", [pack.numCol]: 150, rk: 2 },
              { [pack.itemCol]: "Z", [pack.statusCol]: "g1", [pack.numCol]: 150, rk: 2 },
              { [pack.itemCol]: "W", [pack.statusCol]: "g2", [pack.numCol]: 50, rk: 1 },
            ],
            orderSensitive: true,
          },
        ],
        hints: [`Usa RANK() OVER (PARTITION BY ${pack.statusCol} ORDER BY ${pack.numCol} DESC) para empatar puestos y saltar el siguiente.`],
      }),
    );
  }

  // 12) db.sql.indexes_explain (3 exercises, S1-S3, verified with EXPLAIN (FORMAT JSON))
  for (let i = 0; i < 3; i++) {
    const sub = ((i + 1) as GymSublevel);
    const tbl = `audit_events_${i + 1}`;
    const targetId = 42 + i * 10;
    const targetCode = `EVT-${targetId}`;
    out.push(
      makeEx({
        id: `sql_r3_explain_sargable_${i + 1}`,
        subcategoryId: "db.perf_tx",
        skillId: "db.sql.indexes_explain",
        sublevel: sub,
        difficulty: r3Diff(sub),
        scaffoldingKind: "from_scratch",
        title: `Consulta Sargable sin Seq Scan (EXPLAIN JSON) #${i + 1}`,
        statement: `La tabla ${tbl}(id, code, payload) tiene 600 filas y un índice B-Tree en code. Devuelve id y code donde code = '${targetCode}' SIN romper el índice (EXPLAIN (FORMAT JSON) rechazará Seq Scan).`,
        starterCode: `-- Tabla indexada: ${tbl}(id INT, code TEXT, payload TEXT) · Índice B-Tree en (code)\n`,
        referenceSolution: `SELECT id, code FROM ${tbl} WHERE code = '${targetCode}';`,
        buggyVariant: `SELECT id, code FROM ${tbl} WHERE LOWER(code) = '${targetCode.toLowerCase()}';`,
        datasets: [
          {
            id: "v",
            visibility: "visible",
            label: "Dataset visible (600 filas + índice)",
            seedSql: `CREATE TABLE ${tbl} (id INT PRIMARY KEY, code TEXT NOT NULL, payload TEXT); INSERT INTO ${tbl} SELECT g, 'EVT-' || g, 'p-' || g FROM generate_series(1, 600) g; CREATE INDEX idx_${tbl}_code ON ${tbl}(code); ANALYZE ${tbl};`,
            expectedRows: [{ id: targetId, code: targetCode }],
            orderSensitive: false,
            explainAssertions: { forbiddenNodeTypes: ["Seq Scan"] },
          },
          {
            id: "h",
            visibility: "hidden",
            label: "Dataset oculto (600 filas con offset + índice)",
            seedSql: `CREATE TABLE ${tbl} (id INT PRIMARY KEY, code TEXT NOT NULL, payload TEXT); INSERT INTO ${tbl} SELECT g + 1000, 'EVT-' || g, 'h-' || g FROM generate_series(1, 600) g; CREATE INDEX idx_${tbl}_code ON ${tbl}(code); ANALYZE ${tbl};`,
            expectedRows: [{ id: targetId + 1000, code: targetCode }],
            orderSensitive: false,
            explainAssertions: { forbiddenNodeTypes: ["Seq Scan"] },
          },
        ],
        hints: [`Evita envolver la columna indexada code en funciones como LOWER(code); compara directamente code = '${targetCode}'.`],
      }),
    );
  }

  return out;
}

export const SQL_VERTICAL_SLICE_BANK: readonly ApprovedGymExercise[] = buildSqlVerticalSliceBank();

export function getPlacementExercisesForSql(): ApprovedGymExercise[] {
  const byRank = (r: GymRankId) => SQL_VERTICAL_SLICE_BANK.filter((e) => e.rank === r);
  return [
    ...byRank("R2").slice(0, 4),
    ...byRank("R1").slice(0, 4),
    ...byRank("R0").slice(0, 4),
  ];
}

export function getPhaseExamExercisesForSql(targetRank: GymRankId): ApprovedGymExercise[] {
  const pool = SQL_VERTICAL_SLICE_BANK.filter((e) => e.rank === targetRank);
  // Pick 3 distinct skills + 1 cross-skill integration problem
  const picked: ApprovedGymExercise[] = [];
  const seenSkills = new Set<string>();
  for (const ex of pool) {
    const sid = ex.skillIds[0]!;
    if (!seenSkills.has(sid)) {
      seenSkills.add(sid);
      picked.push(ex);
    }
    if (picked.length >= 3) break;
  }
  // Cross-skill exercise (uses multi_join_dedup or left_join_null combining 2-3 skills)
  const crossSource =
    SQL_VERTICAL_SLICE_BANK.find((e) => e.skillIds[0] === (targetRank === "R0" ? "db.sql.left_join_null" : "db.sql.multi_join_dedup")) ??
    pool[pool.length - 1]!;
  picked.push({
    ...crossSource,
    id: `exam_cross_${targetRank}`,
    skillIds: targetRank === "R0" ? ["db.sql.select_where", "db.sql.null_coalesce", "db.sql.aggregates_basic"] : ["db.sql.left_join_null", "db.sql.group_by_having", "db.sql.subqueries_cte"],
    title: `Integrador Cross-Skill (${targetRank}): ${crossSource.title}`,
  });
  return picked;
}
