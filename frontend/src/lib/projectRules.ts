// The rules of a project: when something happens to a task, what is done with it. Pure.

import { PRIORITY_NAMES } from "./priority";
import { MAX_OWN } from "./projectOwn";
import type { ProjectRule } from "./types";

export const RULE_WHEN = ["group", "subtasks", "unblocked", "overdue", "enters", "created"] as const;
export const RULE_THEN = ["status", "priority", "assignee", "label"] as const;
export const MAX_RULES = MAX_OWN;
/** In a rule of priority: one more than the one it has. */
export const RAISE = "+1";

/** What the rules of a project can name. */
export interface RuleWorld { columns: string[]; types: string[]; people: string[] }

export function parseRules(raw: unknown): ProjectRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => r && typeof r === "object").map((r) => ({ id: String(r.id ?? ""), when: r.when, of: String(r.of ?? ""), then: r.then, to: String(r.to ?? "") }))
    .filter((r) => r.id && RULE_WHEN.includes(r.when) && RULE_THEN.includes(r.then));
}

/** What keeps a rule from working, to be told; empty when nothing does. */
export function ruleProblem(r: Omit<ProjectRule, "id">, { columns, types, people }: RuleWorld): string {
  if (!RULE_WHEN.includes(r.when) || !RULE_THEN.includes(r.then)) return "no está completa";
  if (r.when === "enters" && !columns.includes(r.of)) return "espera una columna que no existe";
  if (r.when === "created" && r.of && !types.includes(r.of)) return "espera un tipo de tarea que no existe";
  if (r.then === "status" && !columns.includes(r.to)) return "lleva a una columna que no existe";
  if (r.then === "status" && r.when === "enters" && r.of === r.to) return "lleva a la misma columna que espera";
  if (r.then === "assignee" && !people.includes(r.to)) return "necesita una persona del proyecto";
  if (r.then === "priority" && ![RAISE, "1", "2", "3", "4"].includes(r.to)) return "necesita una prioridad";
  if (r.then === "label" && !r.to.trim()) return "necesita una etiqueta";
  return "";
}

/** The rules once columns or types have another name. */
export function renameRules<R extends Omit<ProjectRule, "id">>(rules: R[], names: { columns?: Record<string, string>; types?: Record<string, string> }): R[] {
  const column = (c: string): string => names.columns?.[c] ?? c;
  return rules.map((r) => ({
    ...r,
    of: r.when === "enters" ? column(r.of) : r.when === "created" ? names.types?.[r.of] ?? r.of : r.of,
    to: r.then === "status" ? column(r.to) : r.to,
  }));
}

/** A rule in one sentence; `group` is what the project calls what holds tasks, and `person` the name of someone. */
export function ruleText(r: Omit<ProjectRule, "id">, group: string, person: (id: string) => string = (id) => id): string {
  const when: Record<ProjectRule["when"], string> = {
    group: `Al terminar todo lo de una ${group}`, subtasks: "Al terminar las subtareas de una tarea", unblocked: "Cuando una tarea deja de estar bloqueada",
    overdue: "Si una tarea vence", enters: `Al entrar en «${r.of}»`, created: r.of ? `Al crear «${r.of}»` : "Al crear una tarea",
  };
  const then: Record<ProjectRule["then"], string> = {
    status: `pasa a «${r.to}»`, priority: r.to === RAISE ? "sube su prioridad" : `queda con prioridad ${(PRIORITY_NAMES[Number(r.to)] ?? r.to).toLowerCase()}`,
    assignee: `se asigna a ${person(r.to)}`, label: `lleva la etiqueta «${r.to}»`,
  };
  return `${when[r.when]}, ${then[r.then]}`;
}
