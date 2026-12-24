// Tasks that come in a CSV: an export of Jira, or any table with a title per row. Pure: it says what
// would be created, and the core writes it.
//
// The names of the columns of Jira change with its language and its version, so they are only guessed:
// the person sees which one is used for each thing and may choose another.

import { parseCsv } from "./csv";
import { isoDate } from "./tasks";

export const IMPORT_COLUMNS = [
  ["title", "Título", ["summary", "resumen", "title", "titulo", "task name", "card name", "asunto", "name", "nombre"]],
  ["type", "Tipo", ["issue type", "tipo de incidencia", "tipo de actividad", "type", "tipo"]],
  ["status", "Estado", ["status", "estado", "list name", "section/column", "lista", "columna"]],
  ["priority", "Prioridad", ["priority", "prioridad"]],
  ["assignee", "Responsable", ["assignee", "persona asignada", "responsable", "asignado a", "owner"]],
  ["parent", "Padre", ["parent key", "parent", "parent id", "epic link", "parent task", "clave principal", "principal", "enlace de epica", "padre"]],
  ["due", "Vence", ["due date", "due", "fecha de vencimiento", "fecha limite", "vencimiento", "vence"]],
  ["start", "Inicio", ["start date", "fecha de inicio", "inicio"]],
  ["labels", "Etiquetas", ["labels", "label", "etiquetas", "tags"]],
  ["points", "Puntos", ["story points", "story point estimate", "puntos de historia", "points", "puntos"]],
  ["version", "Versión", ["fix versions", "fix version/s", "fix version", "version de correccion", "versiones de correccion"]],
  ["description", "Descripción", ["description", "descripcion", "notes", "notas"]],
  ["key", "Clave", ["issue key", "key", "clave de incidencia", "clave de la incidencia", "clave"]],
  ["id", "Id", ["issue id", "id de la incidencia", "id de incidencia", "task id", "id"]],
  ["category", "Categoría del estado", ["status category", "categoria de estado", "categoria del estado"]],
  ["created", "Creada", ["created", "created at", "creada", "creado", "fecha de creacion"]],
  ["done_at", "Terminada", ["resolved", "completed at", "resuelta", "resuelto", "fecha de resolucion"]],
  ["project", "Proyecto", ["project name", "nombre del proyecto"]],
] as const;

export type ImportColumn = (typeof IMPORT_COLUMNS)[number][0];
/** The headers each thing is read from: the first one with something in the row, or all of them for the labels. */
export type ImportColumns = Record<ImportColumn, string[]>;

export interface ImportedTask {
  /** 0: it takes the next one. */
  number: number;
  title: string;
  description: string;
  type: string;
  status: string;
  priority: number;
  /** Where its parent is in the list; -1 without one. */
  parent: number;
  assignee: string;
  labels: string[];
  version: string;
  points: number | null;
  due: string;
  start: string;
  created: string;
  done_at: string;
}

export interface ImportPlan {
  tasks: ImportedTask[];
  name: string;
  /** Empty when the keys of the file cannot be kept. */
  key: string;
  projects: number;
  software: boolean;
  columns: string[];
  done: string;
  /** Other finished states of the file, all of them in the `done` column. */
  merged: string[];
  /** The types that are not of the app. */
  types: string[];
  people: string[];
  versions: string[];
  /** Rows without a title. */
  skipped: number;
}

export const MAX_IMPORTED = 5000;

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
/** A list is stored separated by commas. */
const item = (s: string, max: number): string => s.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
const unique = (list: string[]): string[] => [...new Set(list.filter(Boolean))];

/** «Custom field (Story Points)» is «story points», and what was an issue may be called a work item. */
const headerName = (h: string): string => (/^(?:custom field|campo personalizado) \((.*)\)$/.exec(plain(h))?.[1] ?? plain(h)).replace(/^work item\b/, "issue").replace(/^work type$/, "issue type");

export const headersOf = (text: string): string[] => unique((parseCsv(text)[0] ?? []).map((h) => h.trim()));

export function guessColumns(headers: string[]): ImportColumns {
  const known = headers.map((h) => [h, headerName(h)] as const);
  return Object.fromEntries(IMPORT_COLUMNS.map(([id, , names]) => [id, names.flatMap((n) => known.filter(([, k]) => k === n).map(([h]) => h))])) as ImportColumns;
}

const TYPES: Array<[string, RegExp]> = [
  ["Submeta", /^(epic|epica|initiative|iniciativa|submeta)$/], ["Historia", /^(story|user story|historia|historia de usuario)$/], ["Error", /^(bug|error|defect|defecto|fallo)$/],
  ["Subtarea", /^(sub-?task|subtarea)$/], ["Mejora", /^(improvement|mejora|new feature|feature|nueva funcion|funcion)$/], ["Tarea", /^(|task|tarea)$/],
];
const PRIORITIES: Array<[number, RegExp]> = [
  [4, /^(highest|blocker|critical|urgent|urgente|mas alta|muy alta|bloqueador|critica)$/], [3, /^(high|major|alta|importante)$/], [1, /^(low|lowest|minor|trivial|baja|mas baja|muy baja|menor)$/],
];
/** 0 to do, 1 doing, 2 done. */
function stage(status: string, category: string): number {
  for (const text of [plain(category), plain(status)]) {
    if (/^(done|closed|resolved|complete|cancel|won'?t|released|hecho|hecha|list[oa]|cerrad|resuelt|terminad|finaliz|complet|cancelad|descartad|publicad)/.test(text)) return 2;
    if (/progress|review|doing|testing|\bqa\b|blocked|curso|progreso|revision|probando|bloquead|haciendo/.test(text)) return 1;
    if (text) return 0;
  }
  return 0;
}

const MONTHS = ["jan|ene", "feb", "mar", "apr|abr", "may", "jun", "jul", "aug|ago", "sep", "oct", "nov", "dec|dic"].map((m) => new RegExp(`^(${m})`));
const day = (y: number, m: number, d: number): string => {
  const year = y < 100 ? 2000 + y : y;
  const date = new Date(year, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d ? isoDate(date) : "";
};
const NUMERIC = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/;

/** Whether the day or the month goes first is the same in the whole file: it is told by the dates that can only be read one way. */
function dateReader(all: string[]): (raw: string) => string {
  const monthFirst = !all.some((s) => Number(NUMERIC.exec(s)?.[1]) > 12) && all.some((s) => Number(NUMERIC.exec(s)?.[2]) > 12);
  return (raw) => {
    const s = plain(raw);
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
    if (m) return day(Number(m[1]), Number(m[2]), Number(m[3]));
    if ((m = NUMERIC.exec(s))) return monthFirst ? day(Number(m[3]), Number(m[1]), Number(m[2])) : day(Number(m[3]), Number(m[2]), Number(m[1]));
    const month = (name: string): number => MONTHS.findIndex((x) => x.test(name)) + 1;
    if ((m = /^(\d{1,2})[-/. ]+(?:de )?([a-z]{3,})\.?[-/. ,]+(?:de )?(\d{4}|\d{2})\b/.exec(s))) return month(m[2]!) ? day(Number(m[3]), month(m[2]!), Number(m[1])) : "";
    if ((m = /^([a-z]{3,})\.? (\d{1,2}),? (\d{4})/.exec(s))) return month(m[1]!) ? day(Number(m[3]), month(m[1]!), Number(m[2])) : "";
    return "";
  };
}

/** What Jira writes most: headings, lists, bold, links and code. The rest stays as it came. */
export function wikiToMarkdown(text: string): string {
  let code = false;
  return text.split(/\r?\n/).map((line) => {
    const fence = /^\s*\{(?:code|noformat)(?::([\w#+-]+))?[^}]*\}\s*$/.exec(line);
    if (fence) {
      code = !code;
      return code ? `\`\`\`${fence[1] ?? ""}` : "```";
    }
    if (code) return line;
    return line
      .replace(/^\s*([*#-]+) (?=\S)/, (_, marks: string) => `${"  ".repeat(marks.length - 1)}${marks.endsWith("#") ? "1." : "-"} `)
      .replace(/^h([1-6])\. */, (_, n: string) => `${"#".repeat(Number(n))} `)
      .replace(/^bq\. */, "> ")
      .replace(/\{\{([^}]+)\}\}/g, "`$1`")
      .replace(/(^|[\s(])\*(\S(?:[^*]*\S)?)\*(?=$|[\s.,;:!?)])/g, "$1**$2**")
      .replace(/\[([^\]|]+)\|([^\]|\s]+)(?:\|[^\]]*)?\]/g, "[$1]($2)")
      .replace(/\[(https?:\/\/[^\]\s]+)\]/g, "<$1>");
  }).join("\n").trim();
}

/** Throws with what is missing. */
export function planImport(text: string, columns: ImportColumns): ImportPlan {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map((h) => h.trim());
  const at = Object.fromEntries(IMPORT_COLUMNS.map(([id]) => [id, columns[id].flatMap((h) => names.flatMap((n, i) => (n === h ? [i] : [])))])) as Record<ImportColumn, number[]>;
  if (!at.title.length) throw new Error("No encuentro la columna del título: elígela en la lista.");
  const all = (row: string[], c: ImportColumn): string[] => at[c].map((i) => (row[i] ?? "").trim()).filter(Boolean);
  const one = (row: string[], c: ImportColumn): string => all(row, c)[0] ?? "";

  const kept = rows.filter((r) => one(r, "title"));
  if (!kept.length) throw new Error("El archivo no tiene tareas.");
  if (kept.length > MAX_IMPORTED) throw new Error(`Son ${kept.length} tareas y se pueden importar hasta ${MAX_IMPORTED} de una vez. Expórtalas por partes.`);

  // ── The columns of the board, in the order work goes through them ──
  const states = new Map<string, { stage: number; count: number }>();
  for (const r of kept) {
    const name = item(one(r, "status"), 40);
    if (!name) continue;
    const s = states.get(name) ?? { stage: stage(name, one(r, "category")), count: 0 };
    s.count++;
    states.set(name, s);
  }
  const of = (n: number): string[] => [...states].filter(([, s]) => s.stage === n).map(([name]) => name);
  const finished = [...states].filter(([, s]) => s.stage === 2).sort((a, b) => b[1].count - a[1].count).map(([name]) => name);
  // Of as many tasks, the one that is called as it should.
  const done = finished.find((n) => states.get(n)!.count === states.get(finished[0]!)!.count && /^(done|hech|list)/.test(plain(n))) ?? finished[0] ?? "Hecho";
  const open = states.size ? [...of(0), ...of(1)] : ["Por hacer", "En curso"];
  if (!open.length) open.push("Por hacer");

  // ── Keys ──
  const jira = columns.key.some((h) => headerName(h) !== "key" && headerName(h) !== "clave") || columns.category.length > 0;
  const keys = kept.map((r) => /^([A-Z][A-Z0-9_]*)-(\d+)$/.exec(one(r, "key")));
  const prefixes = unique(keys.map((k) => k?.[1] ?? ""));
  const keeps = prefixes.length === 1 && keys.every(Boolean) && new Set(keys.map((k) => k![2])).size === kept.length;
  const place = new Map<string, number>();
  kept.forEach((r, i) => { for (const ref of [one(r, "key"), one(r, "id")]) if (ref && !place.has(ref)) place.set(ref, i); });

  const own = new Map<string, string>();
  const types = kept.map((r) => {
    const raw = one(r, "type");
    const known = TYPES.find(([, re]) => re.test(plain(raw)))?.[0];
    if (known) return known;
    if (!own.has(plain(raw))) own.set(plain(raw), raw.replace(/\s+/g, " ").slice(0, 40));
    return own.get(plain(raw))!;
  });

  // ── What hangs from what ──
  const parents = kept.map((r, i) => {
    const found = all(r, "parent").map((ref) => place.get(ref) ?? -1).find((n) => n >= 0 && n !== i) ?? -1;
    // An epic only hangs from another one.
    return found >= 0 && types[i] === "Submeta" && types[found] !== "Submeta" ? -1 : found;
  });
  parents.forEach((_, i) => {
    const seen = new Set([i]);
    for (let n = i; parents[n]! >= 0; n = parents[n]!) {
      if (seen.has(parents[n]!)) { parents[n] = -1; break; }
      seen.add(parents[n]!);
    }
  });

  const readDate = dateReader(kept.flatMap((r) => (["due", "start", "created", "done_at"] as const).map((c) => plain(one(r, c)))));
  const date = (r: string[], c: ImportColumn): string => readDate(one(r, c));
  const tasks = kept.map((r, i): ImportedTask => {
    const status = item(one(r, "status"), 40);
    const points = Math.round(Number(one(r, "points").replace(",", ".")));
    const description = jira ? wikiToMarkdown(one(r, "description")) : one(r, "description");
    const origin = !keeps && keys[i] ? `Clave de origen: ${keys[i]![0]}` : "";
    return {
      number: keeps ? Number(keys[i]![2]) : 0,
      title: one(r, "title").replace(/\s+/g, " ").slice(0, 200),
      description: [description, origin].filter(Boolean).join("\n\n"),
      type: types[i] === "Subtarea" && parents[i]! < 0 ? "Tarea" : types[i]!,
      status: finished.includes(status) ? done : status || open[0]!,
      priority: PRIORITIES.find(([, re]) => re.test(plain(one(r, "priority"))))?.[0] ?? 2,
      parent: parents[i]!,
      assignee: one(r, "assignee").replace(/\s+/g, " ").slice(0, 60),
      labels: unique(all(r, "labels").flatMap((l) => l.split(/[,;]/)).map((l) => item(l, 40))).slice(0, 30),
      version: item(one(r, "version"), 60),
      points: points > 0 && points <= 100 ? points : null,
      due: date(r, "due"), start: date(r, "start"), created: date(r, "created"), done_at: date(r, "done_at"),
    };
  });

  return {
    tasks, name: one(kept[0]!, "project"), key: keeps ? prefixes[0]! : "", projects: prefixes.length,
    software: tasks.some((t) => t.type === "Historia" || t.points !== null), columns: [...open, done], done, merged: finished.filter((n) => n !== done),
    types: [...own.values()], people: unique(tasks.map((t) => t.assignee)), versions: unique(tasks.map((t) => t.version)), skipped: rows.length - kept.length,
  };
}
