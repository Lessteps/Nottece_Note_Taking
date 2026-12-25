// Proyectos state: the board of projects, the open project and its issue panel.

import { onDataChange } from "../lib/dataChanged";
import { create } from "zustand";
import { api } from "../lib/bridge";
import { pendingNotice } from "../lib/projectSoftware";
import { EMPTY_FILTER } from "../lib/projectFilter";
import type { CycleView } from "../lib/projectPlan";
import type { Area, Issue, ProjectCard, ProjectDetail, ProjectsMeta, TaskFilter } from "../lib/types";
import { useApp } from "./app";

export type ProjectTab = "resumen" | "hoy" | "bandeja" | "planificar" | "submetas" | "versiones" | "tablero" | "lista" | "calendario" | "notas";

interface ProjectsState {
  cards: ProjectCard[];
  meta: ProjectsMeta | null;
  areas: Area[];
  loaded: boolean;
  openId: string | null;
  /** What is seen when no project is open. */
  home: "tablero" | "trabajo";
  detail: ProjectDetail | null;
  tab: ProjectTab;
  issueId: string | null;
  /** The submeta whose own statistics page is open (Submetas tab). */
  submetaId: string | null;
  /** Dialogs: project editor ("" = new) and the create-issue form. */
  /** The project being changed; empty = a new one. */
  editing: string | null;
  /** The template a new project was asked with. */
  startKind: string;
  creating: { status?: string; parent?: string; type?: string; cycle?: string } | null;
  /** What the board and the list show of the open project. */
  filter: TaskFilter;
  /** What the board shows of a project that works by cycles. */
  cycleView: CycleView;

  loadAll: () => Promise<void>;
  open: (pid: string | null) => Promise<void>;
  goHome: (home: ProjectsState["home"]) => Promise<void>;
  reload: () => Promise<void>;
  setTab: (t: ProjectTab) => void;
  openIssue: (xid: string | null) => void;
  openSubmeta: (xid: string | null) => void;
  setEditing: (pid: string | null, kind?: string) => void;
  setCreating: (c: ProjectsState["creating"]) => void;
  setFilter: (f: TaskFilter) => void;
  /** Only what hangs from a submeta. */
  setGoalFilter: (id: string) => void;
  setCycleView: (v: CycleView) => void;
  updateIssue: (xid: string, fields: Partial<Issue>) => Promise<boolean>;
  /** `put`: what else changes, as when it is dropped in another lane. */
  moveIssue: (xid: string, status: string, index: number, put?: Partial<Issue>) => Promise<void>;
}

function fail(e: unknown) {
  useApp.getState().toast("error", (e as Error).message);
}

export const useProjects = create<ProjectsState>((set, get) => ({
  cards: [],
  meta: null,
  areas: [],
  loaded: false,
  openId: null,
  home: "tablero",
  detail: null,
  tab: "resumen",
  issueId: null,
  submetaId: null,
  editing: null,
  startKind: "",
  creating: null,
  filter: EMPTY_FILTER,
  cycleView: "actual",

  loadAll: async () => {
    try {
      const [cards, meta, areas] = await Promise.all([
        api.projectsList(), get().meta ? Promise.resolve(get().meta!) : api.projectsMeta(), api.areasList()]);
      set({ cards, meta, areas, loaded: true });
    } catch (e) {
      fail(e);
    }
  },

  open: async (pid) => {
    if (!pid) {
      set({ openId: null, detail: null, issueId: null, submetaId: null });
      void get().loadAll();
      return;
    }
    if (pid !== get().openId) set({ tab: "resumen", issueId: null, submetaId: null, filter: EMPTY_FILTER, cycleView: "actual", detail: null });
    set({ openId: pid });
    await get().reload();
  },

  goHome: async (home) => {
    set({ home });
    await get().open(null);
  },

  reload: async () => {
    const pid = get().openId;
    if (!pid) return;
    try {
      const detail = await api.projectsGet(pid);
      if (get().openId === pid) {
        const issueId = get().issueId;
        set({ detail, issueId: issueId && detail.issues.some((i) => i.id === issueId) ? issueId : null });
      }
      void api.projectsList().then((cards) => set({ cards })).catch(() => undefined);
    } catch (e) {
      set({ openId: null, detail: null });
      fail(e);
    }
  },

  setTab: (tab) => set({ tab, submetaId: null }),
  openIssue: (issueId) => set({ issueId }),
  openSubmeta: (submetaId) => set({ submetaId, tab: "submetas" }),
  setEditing: (editing, startKind = "") => set({ editing, startKind }),
  setCreating: (creating) => set({ creating }),
  setFilter: (filter) => set({ filter }),
  setGoalFilter: (goal) => set({ filter: { ...EMPTY_FILTER, goal } }),
  setCycleView: (cycleView) => set({ cycleView }),

  updateIssue: async (xid, fields) => {
    const pid = get().openId;
    const d = get().detail;
    if (!pid || !d) return false;
    set({ detail: { ...d, issues: d.issues.map((i) => (i.id === xid ? { ...i, ...fields } : i)) } });
    try {
      await api.issueUpdate(pid, xid, fields);
      await get().reload();
      return true;
    } catch (e) {
      set({ detail: d });
      fail(e);
      return false;
    }
  },

  moveIssue: async (xid, status, index, put) => {
    const pid = get().openId;
    const d = get().detail;
    if (!pid || !d) return;
    const done = d.project.done_column === status;
    set({ detail: { ...d, issues: d.issues.map((i) => (i.id === xid ? { ...i, ...put, status, done } : i)) } });
    try {
      if (put) await api.issueUpdate(pid, xid, put);
      await api.issueMove(pid, xid, status, index);
      const moved = issueById(d, xid);
      const notice = done && moved && !moved.done ? pendingNotice(moved) : "";
      if (notice) useApp.getState().toast("info", notice);
      await get().reload();
    } catch (e) {
      set({ detail: d });
      fail(e);
    }
  },
}));

export function issueById(d: ProjectDetail | null, id: string): Issue | undefined {
  return d?.issues.find((i) => i.id === id);
}

export function descendants(d: ProjectDetail, id: string): Set<string> {
  const out = new Set<string>();
  const stack = [...(issueById(d, id)?.children ?? [])];
  while (stack.length) {
    const cur = stack.pop()!;
    if (out.has(cur)) continue;
    out.add(cur);
    stack.push(...(issueById(d, cur)?.children ?? []));
  }
  return out;
}

onDataChange(() => {
  const { loaded, loadAll, reload } = useProjects.getState();
  if (loaded) void loadAll();
  void reload();
});
