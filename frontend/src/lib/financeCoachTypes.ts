// Tipos compartidos entre Main (src/core/ y src/api/) y Renderer (src/store/ y src/components/)
// para el Coach Financiero IA, en un archivo aparte sin dependencias externas.

export interface FinanceMovementSummary {
  /** Movement id, so the advisor can point at an exact record when correcting it. */
  id?: string;
  date: string;
  type: string;
  what: string;
  amount_cents: number;
  category?: string;
  /** Account name, when the movement is tied to one. */
  account?: string;
  /** True when the movement has an invoice/receipt attached (image or PDF). */
  receipt?: boolean;
  /** Line items read from the scanned receipt, when it was scanned with item detail. */
  items?: Array<{ name: string; amount_cents: number; category?: string }>;
}

/** One closed or running month of the rolling history shown to the coach. */
export interface FinanceMonthSummary {
  /** `YYYY-MM`. */
  month: string;
  income_cents: number;
  spent_cents: number;
  saved_cents: number;
  balance_cents: number;
  /** Receipts attached to movements dated in this month. */
  receipt_count: number;
  /** Largest expense categories of the month, biggest first. */
  top_categories: Array<{ name: string; spent_cents: number }>;
}

export interface FinanceContextData {
  currency: string;
  monthLabel: string;
  monthTotals: {
    spent_cents: number;
    income_cents: number;
    saved_cents: number;
    balance_cents: number;
  };
  budget_cents: number;
  pace?: {
    daysElapsed: number;
    totalDays: number;
    dailyAverageCents: number;
    projectedMonthEndCents: number;
    status: "under" | "over" | "on_track";
  };
  categories: Array<{
    name: string;
    kind: "gasto" | "ingreso";
    budget_cents?: number;
    spent_cents?: number;
  }>;
  goals: Array<{
    name: string;
    target_cents: number;
    saved_cents: number;
  }>;
  recurrents: Array<{
    what: string;
    amount_cents: number;
    type: string;
    frequency: string;
  }>;
  movements?: FinanceMovementSummary[];
  /** Inclusive window the `movements` list covers, `YYYY-MM-DD`. */
  movementsWindow?: { from: string; to: string; truncated: boolean };
  /** Oldest first; the last entry is the running month. */
  monthlyHistory?: FinanceMonthSummary[];
  netWorth?: {
    assets_cents: number;
    liabilities_cents: number;
    net_worth_cents: number;
  };
  accounts?: Array<{
    name: string;
    type: string;
    balance_cents: number;
    credit_limit_cents?: number;
  }>;
  safeToSpend?: {
    safe_today_cents: number;
    safe_month_cents: number;
    committed_upcoming_cents: number;
    basis: string;
    status: string;
  };
  upcomingDueCount?: number;
  cashFlow30d?: {
    ending_balance_cents: number;
    net_change_cents: number;
    goes_negative: boolean;
    first_negative_date: string | null;
  };
  debtSummary?: {
    total_debt_cents: number;
    avalanche_months: number;
    avalanche_interest_cents: number;
    interest_saved_cents: number;
    unpayable?: boolean;
  };
  anomalies?: Array<{ title: string; detail: string }>;
  wealthTrend?: { months: number; from_cents: number; to_cents: number; delta_pct: number | null };
  executive?: {
    savings_rate_pct: number | null;
    runway_months: number | null;
    anomaly_count: number;
  };
}
