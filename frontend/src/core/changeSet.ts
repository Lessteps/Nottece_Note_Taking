// What an action of the chat changed on disk, and how to take it back without touching what was changed later.
//
// JSON files are compared record by record, so undoing one expense leaves the ones added after it. Text files
// go back only while they are as the action left them. Logs (.jsonl) only grow: undoing takes out the lines of
// the action, wherever they are by then.

import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "./errors.js";
import { dumpJson, writeText } from "./store.js";

/** A step into a JSON value: a key, or a record of a list found by its `id` (or its `date`). */
type Step = string | { by: "id" | "date" | "slug"; is: string };

interface JsonOp {
  at: Step[];
  /** Missing when it did not exist. */
  before?: unknown;
  after?: unknown;
  /** Position in its list, for a record that has to come back. */
  index?: number;
}

export interface FileChange {
  /** Relative to the vault, with `/`. */
  path: string;
  /** Folder it belongs to: empty folders are removed up to here. */
  scope: string;
  /** Null when the file did not exist. */
  before: string | null;
  after: string | null;
  /** Only for JSON that exists after the change. It replaces `before` and `after`, which would hold the whole file. */
  ops?: JsonOp[];
  /** Only for logs: what the action added at the end. */
  added?: string;
}

export const CHANGED_LATER = "Lo cambiaste después, así que no se puede deshacer desde aquí.";

const TEXT_FILE = /\.(jsonl?|md)$/i;
const LOG_FILE = /\.jsonl$/i;
const MAX_BYTES = 10 * 1024 * 1024;
/** When something was last saved: it always moves on and never goes back. */
const STAMP = /^(updated|updated_at|updatedAt|modified)$/;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).filter(([k]) => !STAMP.test(k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]),
  );
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** How the records of a list are told apart, or null when they cannot be. */
function keyOf(list: unknown[]): "id" | "date" | "slug" | null {
  return (["id", "slug", "date"] as const).find((k) => {
    const keys = list.map((x) => (isRecord(x) ? x[k] : undefined));
    return keys.every((x) => typeof x === "string" && x) && new Set(keys).size === keys.length;
  }) ?? null;
}

function diff(before: unknown, after: unknown, at: Step[], out: JsonOp[]): void {
  if (same(before, after)) return;
  if (isRecord(before) && isRecord(after)) {
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!STAMP.test(k)) diff(before[k], after[k], [...at, k], out);
    }
    return;
  }
  if (Array.isArray(before) && Array.isArray(after) && before.length + after.length > 0) {
    const by = keyOf(before.length ? before : after);
    if (by && (!after.length || keyOf(after) === by)) {
      const is = (x: unknown): string => String((x as Record<string, unknown>)[by]);
      const then = new Map(after.map((x) => [is(x), x]));
      const had = new Set(before.map(is));
      before.forEach((x, index) => {
        const step: Step = { by, is: is(x) };
        if (then.has(is(x))) diff(x, then.get(is(x)), [...at, step], out);
        else out.push({ at: [...at, step], before: x, index });
      });
      for (const x of after) if (!had.has(is(x))) out.push({ at: [...at, { by, is: is(x) }], after: x });
      return;
    }
  }
  out.push({ at, ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) });
}

/** Puts back one change. Throws when what is there is no longer what the action left. */
function revertOp(rootValue: unknown, op: JsonOp): unknown {
  if (!op.at.length) {
    if (!same(rootValue, op.after)) throw new ApiError(CHANGED_LATER);
    return op.before;
  }
  const last = op.at.at(-1)!;
  let parent: any = rootValue;
  for (const step of op.at.slice(0, -1)) {
    parent = typeof step === "string" ? parent?.[step] : Array.isArray(parent) ? parent.find((x) => x?.[step.by] === step.is) : undefined;
  }
  if (typeof last === "string") {
    if (!isRecord(parent) || !same(parent[last], op.after)) throw new ApiError(CHANGED_LATER);
    if ("before" in op) parent[last] = op.before;
    else delete parent[last];
    return rootValue;
  }
  if (!Array.isArray(parent)) throw new ApiError(CHANGED_LATER);
  const i = parent.findIndex((x) => x?.[last.by] === last.is);
  if (!same(i < 0 ? undefined : parent[i], op.after)) throw new ApiError(CHANGED_LATER);
  if (i < 0) parent.splice(Math.min(op.index ?? parent.length, parent.length), 0, op.before);
  else parent.splice(i, 1);
  return rootValue;
}

/**
 * What a new JSON file was before its first records: its empty lists and sections, and the settings it is born
 * with. Those are not a change of the action, so the person may write them later. A number is one: a budget.
 */
function withoutRecords(file: unknown): unknown {
  const empty = (value: unknown): unknown => {
    if (Array.isArray(value)) return [];
    const inside = Object.values(value as Record<string, unknown>);
    // With values of its own it is a record, such as the mark of an exercise: it did not exist.
    if (inside.some((v) => v === null || typeof v !== "object")) return undefined;
    return sections(value as Record<string, unknown>);
  };
  const sections = (record: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(record).map(([k, v]) => [k, v !== null && typeof v === "object" ? empty(v) : undefined]).filter(([, v]) => v !== undefined),
    );
  if (Array.isArray(file)) return [];
  if (!isRecord(file)) return file;
  return { ...Object.fromEntries(Object.entries(file).filter(([, v]) => v === null || v === 0 || typeof v === "string" || typeof v === "boolean")), ...sections(file) };
}

const parse = (text: string | null): unknown => {
  try {
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
};

function readScope(root: string, scope: string, out: Map<string, { text: string; scope: string }>): void {
  const visit = (abs: string): void => {
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(abs);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(abs)) if (!name.startsWith(".")) visit(path.join(abs, name));
    } else if (stat.isFile() && TEXT_FILE.test(abs) && stat.size <= MAX_BYTES) {
      out.set(path.relative(root, abs).split(path.sep).join("/"), { text: fs.readFileSync(abs, "utf8"), scope });
    }
  };
  visit(path.join(root, ...scope.split("/")));
}

function read(root: string, scopes: string[]): Map<string, { text: string; scope: string }> {
  const out = new Map<string, { text: string; scope: string }>();
  for (const scope of scopes) readScope(root, scope, out);
  return out;
}

/** Runs something and says what it changed in those folders or files. If it fails half way, nothing stays. */
export function recordChanges<T>(root: string, scopes: string[], run: () => T): { result: T; changes: FileChange[] } {
  const before = read(root, scopes);
  const collect = (): FileChange[] => {
    const after = read(root, scopes);
    const changes: FileChange[] = [];
    for (const file of new Set([...before.keys(), ...after.keys()])) {
      const was = before.get(file)?.text ?? null;
      const is = after.get(file)?.text ?? null;
      if (was === is) continue;
      const change: FileChange = { path: file, scope: (after.get(file) ?? before.get(file))!.scope, before: was, after: is };
      if (LOG_FILE.test(file)) {
        if (is?.startsWith(was ?? "")) changes.push({ ...change, before: "", after: "", added: is.slice((was ?? "").length) });
        continue;
      }
      if (is !== null && /\.json$/i.test(file)) {
        const now = parse(is);
        const old = was === null ? withoutRecords(now) : parse(was);
        if (now !== undefined && old !== undefined) {
          const ops: JsonOp[] = [];
          diff(old, now, [], ops);
          if (was !== null && !ops.length) continue;
          changes.push({ ...change, ops, ...(was === null ? {} : { before: "", after: "" }) });
          continue;
        }
      }
      changes.push(change);
    }
    return changes;
  };
  try {
    return { result: run(), changes: collect() };
  } catch (e) {
    revertChanges(root, collect());
    throw e;
  }
}

/** Takes the changes back, all or none. */
export function revertChanges(root: string, changes: FileChange[]): void {
  const next: { abs: string; scope: string; text: string | null }[] = [];
  for (const c of changes) {
    const abs = path.resolve(root, ...c.path.split("/"));
    if (!abs.startsWith(path.resolve(root) + path.sep)) throw new ApiError("Ruta inválida.");
    const now = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
    const scope = path.resolve(root, ...c.scope.split("/"));
    if (c.added !== undefined) {
      // Never in the way: lines that are not there any more are nothing to take back.
      if (now?.includes(c.added)) next.push({ abs, scope, text: now.replace(c.added, () => "") || null });
      continue;
    }
    const whole = !c.ops || c.before === null;
    if (whole && now === c.after) {
      next.push({ abs, scope, text: c.before });
    } else if (c.ops?.length && now !== null) {
      let value = parse(now);
      if (value === undefined) throw new ApiError(CHANGED_LATER);
      for (const op of [...c.ops].reverse()) value = revertOp(value, op);
      next.push({ abs, scope, text: dumpJson(value) });
    } else {
      throw new ApiError(CHANGED_LATER);
    }
  }
  for (const { abs, scope, text } of next) {
    if (text !== null) {
      writeText(abs, text);
      continue;
    }
    fs.rmSync(abs, { force: true });
    for (let dir = path.dirname(abs); dir !== scope && dir.startsWith(scope + path.sep); dir = path.dirname(dir)) {
      try {
        fs.rmdirSync(dir);
      } catch {
        break; // something else lives there
      }
    }
  }
}
