// The lanes that split the board, and what a task takes when it is dropped in one. Pure.

import { PRIORITY_COLOURS, PRIORITY_NAMES } from "./priority";
import { epicColour, epicsOf, groupWords } from "./projectSoftware";
import type { Issue, ProjectDetail } from "./types";

export type LaneBy = "" | "goal" | "person" | "priority";
export type CardSize = "compact" | "full";
/** How who looks at it wants the board: it is kept in the computer, not in the project. */
export interface BoardView { lanes: LaneBy; size: CardSize }

export interface Lane {
  id: string;
  name: string;
  colour?: string;
  /** What makes a task be of this lane. */
  put: Partial<Pick<Issue, "parent" | "assignee" | "priority">>;
  tasks: Issue[];
}

const GOAL = "Submeta";

/** `tasks` are the ones that are seen. A lane without any stays, to drop on it, unless what it is about is over. */
export function lanesOf(by: Exclude<LaneBy, "">, tasks: Issue[], { issues, people, project }: Pick<ProjectDetail, "issues" | "people" | "project">): Lane[] {
  if (by === "priority") {
    return [4, 3, 2, 1].map((n) => ({ id: String(n), name: PRIORITY_NAMES[n]!, colour: PRIORITY_COLOURS[n], put: { priority: n }, tasks: tasks.filter((t) => t.priority === n) }));
  }
  if (by === "person") {
    const known = new Set(people.map((p) => p.id));
    return [
      ...people.map((p) => ({ id: p.id, name: p.name, colour: p.colour, put: { assignee: p.id }, tasks: tasks.filter((t) => t.assignee === p.id) })),
      { id: "", name: "Sin responsable", put: { assignee: "" }, tasks: tasks.filter((t) => !known.has(t.assignee)) },
    ];
  }
  const epics = epicsOf(issues);
  return [
    ...issues.filter((i) => i.type === GOAL).map((g) => ({ id: g.id, name: g.title, colour: epicColour(g), put: { parent: g.id }, tasks: tasks.filter((t) => epics.get(t.id)?.id === g.id), over: g.done }))
      .filter((l) => l.tasks.length || !l.over).map(({ over: _, ...lane }) => lane),
    { id: "", name: `Sin ${groupWords(project).one}`, put: { parent: "" }, tasks: tasks.filter((t) => !epics.has(t.id)) },
  ];
}

/** What to change in a task dropped in a lane; null when it is already there or cannot be: a subtask goes where its task does. */
export function laneChange(by: LaneBy, lane: Lane, task: Issue, issues: Issue[]): Lane["put"] | null {
  if (lane.tasks.some((t) => t.id === task.id)) return null;
  if (by === "goal" && issues.some((i) => i.id === task.parent && i.type !== GOAL)) return null;
  return lane.put;
}

const KEY = "nv.projects.board";

export function readBoardView(): BoardView {
  let raw: Partial<BoardView> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch { /* Nothing kept, or nothing that can be read: the usual board. */ }
  return { lanes: raw.lanes && ["goal", "person", "priority"].includes(raw.lanes) ? raw.lanes : "", size: raw.size === "compact" ? "compact" : "full" };
}

export function keepBoardView(view: BoardView): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(view));
  } catch { /* It is only a comfort. */ }
}
