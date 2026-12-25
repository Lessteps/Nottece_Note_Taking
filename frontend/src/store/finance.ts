// Finanzas state: the view, catalogues (categories, goals) and dialogs.

import { onDataChange } from "../lib/dataChanged";
import { create } from "zustand";
import { persistField } from "./navState";
import { api } from "../lib/bridge";
import type { FinAccount, FinCategory, FinGoal, FinMeta, FinSidebar, Movement, MovementType } from "../lib/types";
import { useApp } from "./app";

export type FinView = "diario" | "resumen" | "presupuesto" | "proyeccion" | "periodo" | "cuentas" | "facturas" | "metas" | "categorias" | "recurrentes" | "informes";

/** Vistas 2A: semanal/mensual/anual se fundieron en "periodo". */
const LEGACY_VIEWS = new Set(["semanal", "mensual", "anual"]);

export interface MovementEdit {
  day: string;
  kind: MovementType;
  movement?: Movement;
  preset?: Partial<Movement>;
  /** Called after a successful save (e.g. a savings check). */
  onSaved?: () => void;
  onCancel?: () => void;
}

interface FinState {
  view: FinView;
  meta: FinMeta | null;
  sidebar: FinSidebar | null;
  loaded: boolean;
  version: number;
  editing: MovementEdit | null;
  goalId: string | null;
  goalEditing: string | null;    // "" = new
  accountEditing: string | null; // "" = new
  reconcilingAccountId: string | null;
  lastAccountId: string;
  categoryEditing: { id: string; kind: "gasto" | "ingreso" } | null;
  recurringEditing: { id: string } | null;    // {} = new
  importOpen: boolean;
  exportOpen: boolean;
  exportScope: "month" | "year" | "all";
  receiptScannerOpen: boolean;

  setView: (v: FinView) => void;
  load: () => Promise<void>;
  changed: () => Promise<void>;
  edit: (e: MovementEdit | null) => void;
  openGoal: (id: string | null) => void;
  setGoalEditing: (id: string | null) => void;
  setAccountEditing: (id: string | null) => void;
  setReconcilingAccountId: (id: string | null) => void;
  setLastAccountId: (id: string) => void;
  setCategoryEditing: (c: FinState["categoryEditing"]) => void;
  setRecurringEditing: (r: FinState["recurringEditing"]) => void;
  setImportOpen: (open: boolean) => void;
  setExportOpen: (open: boolean, scope?: "month" | "year" | "all") => void;
  setReceiptScannerOpen: (open: boolean) => void;
}

export const useFinance = create<FinState>((set, get) => ({
  view: "diario",
  meta: null,
  sidebar: null,
  loaded: false,
  version: 0,
  editing: null,
  goalId: null,
  goalEditing: null,
  accountEditing: null,
  reconcilingAccountId: null,
  lastAccountId: "",
  categoryEditing: null,
  recurringEditing: null,
  importOpen: false,
  exportOpen: false,
  exportScope: "month",
  receiptScannerOpen: false,

  setView: (view) => set({ view, goalId: null }),
  load: async () => {
    try {
      const [meta, sidebar] = await Promise.all([api.finMeta(), api.finSidebar()]);
      // Materializa recurrentes vencidos antes de pintar: el Diario los ve ya creados.
      let auto = 0;
      try {
        const { todayIso } = await import("../lib/tasks");
        auto = (await api.finRecurringRun(todayIso()))?.created ?? 0;
      } catch {
        /* sin recurrentes no se rompe nada */
      }
      if (auto > 0) {
        useApp.getState().toast("info", auto === 1
          ? "Se creó 1 movimiento automático (recurrente)."
          : `Se crearon ${auto} movimientos automáticos (recurrentes).`);
      }
      // Migra la vista guardada por versiones viejas (semanal/mensual/anual).
      set((s) => ({ meta, sidebar, loaded: true, version: s.version + 1, view: LEGACY_VIEWS.has(s.view as string) ? "periodo" : s.view }));
    } catch (e) {
      useApp.getState().toast("error", (e as Error).message);
    }
  },
  changed: () => get().load(),
  edit: (editing) => set({ editing }),
  openGoal: (goalId) => set({ goalId, view: "metas" }),
  setGoalEditing: (goalEditing) => set({ goalEditing }),
  setAccountEditing: (accountEditing) => set({ accountEditing }),
  setReconcilingAccountId: (reconcilingAccountId) => set({ reconcilingAccountId }),
  setLastAccountId: (lastAccountId) => set({ lastAccountId }),
  setCategoryEditing: (categoryEditing) => set({ categoryEditing }),
  setRecurringEditing: (recurringEditing) => set({ recurringEditing }),
  setImportOpen: (importOpen) => set({ importOpen }),
  setExportOpen: (exportOpen, scope = "month") => set({ exportOpen, exportScope: scope }),
  setReceiptScannerOpen: (receiptScannerOpen) => set({ receiptScannerOpen }),
}));

export function categoryOf(meta: FinMeta | null, id: string | undefined): FinCategory | undefined {
  return id ? meta?.categories.find((c) => c.id === id) : undefined;
}

export function goalOf(meta: FinMeta | null, id: string | undefined): FinGoal | undefined {
  return id ? meta?.goals.find((g) => g.id === id) : undefined;
}

export function accountOf(meta: FinMeta | null, id: string | undefined): FinAccount | undefined {
  return id ? meta?.accounts?.find((a) => a.id === id) : undefined;
}

// La vista interna del módulo se recuerda entre reinicios.
persistField(useFinance, "view", "finance.view");
persistField(useFinance, "lastAccountId", "finance.lastAccountId");

onDataChange(() => {
  if (useFinance.getState().loaded) void useFinance.getState().changed();
});
