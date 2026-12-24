import { FinanceCalendarSource, FinanceManager, totals, type FinanceTotals } from "../core/financeManager.js";
import type { AppState } from "./appState.js";
import { financeApi } from "./modules/finance.js";
import { financeCoachApi } from "./modules/financeCoach.js";
import { financeReceiptApi } from "./modules/financeReceipt.js";
import type { Registry } from "./registry.js";
import { financeSkill } from "./skills/finance.js";

export interface FinanceProvider {
  open(root: string): { manager: FinanceManager; calendar: FinanceCalendarSource };
  overview(manager: FinanceManager, day: Date): {
    day: FinanceTotals;
    month: FinanceTotals;
    prev: FinanceTotals;
    checks: Array<{ goal: { id: string; name: string; icon: string; colour: string; suggested_cents: number }; checked: boolean }>;
  };
  methods(app: AppState): Registry;
}

export const financeProvider: FinanceProvider = {
  open(root) {
    const manager = new FinanceManager(root);
    return { manager, calendar: new FinanceCalendarSource(manager) };
  },
  overview(manager, day) {
    manager.ensureDefaults();
    const [month, prev] = manager.compareMonth(day.getFullYear(), day.getMonth() + 1);
    return {
      day: totals(manager.day(day)), month, prev,
      checks: manager.dueChecks(day).map(([{ id, name, icon, colour, suggested_cents }, checked]) => ({
        goal: { id, name, icon, colour, suggested_cents }, checked,
      })),
    };
  },
  methods: (app) => ({ ...financeApi(app), ...financeCoachApi(app), ...financeReceiptApi(app), _assistant_skill_finanzas: () => financeSkill(app) }),
};
