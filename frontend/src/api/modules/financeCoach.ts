// Coach Financiero IA para el módulo de Finanzas.
//
// Mantiene conversaciones privadas 100% aisladas de Notas, Mentor y Ejercicio
// en `~/.notevault/finance_coach_conversations/`, e inyecta dinámicamente en el
// System Prompt el balance del mes, presupuesto, ritmo de gasto (pace) y metas.

import {
  AIConfig,
  AIError,
  BRIDGE_URLS,
  buildBridgePrompt,
  sendChat,
  streamChat,
  type ChatMessage,
} from "../../core/aiClient.js";
import {
  ConversationStore,
  sanitizeTitle,
  type Conversation,
  type ConversationMeta,
} from "../../core/conversations.js";
import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { computeBudgetOverview } from "../../core/financeBudget.js";
import { computeExecutiveDashboard } from "../../core/financeExecutive.js";
import { computeWealthForecast } from "../../core/financeForecast.js";
import { FinanceManager, sanitizeReceiptItems, totals as totalsOf } from "../../core/financeManager.js";
import { buildFinanceCoachPrompt } from "../../core/financeCoachPrompt.js";
import type { FinanceContextData, FinanceMonthSummary, FinanceMovementSummary } from "../../lib/financeCoachTypes.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";

const MAX_HISTORY = 40;
const MAX_TEXT = 60_000;
/** Days of movements and months of history handed to the coach. */
const MOVEMENT_WINDOW_DAYS = 90;
const MAX_COACH_MOVEMENTS = 400;
const HISTORY_MONTHS = 12;
/** Receipt line items shown to the coach: per movement and across the whole window. */
const MAX_ITEMS_PER_MOVEMENT = 15;
const MAX_COACH_RECEIPT_ITEMS = 150;
const MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const TITLE_PROMPT =
  "Eres quien titula conversaciones con el Asesor Financiero en NoteVault. " +
  "Devuelve SOLO un título de 3 a 6 palabras, en español, sin comillas, sin puntuación final " +
  "y sin la palabra «conversación». Debe describir el tema o consulta financiera tratada.";

const TITLE_BUDGETS = [1500, 2500];

function titleFallback(question: string): string {
  const line = String(question || "")
    .trim()
    .split(/[\r\n]+/)[0]
    ?.trim();
  if (!line) return "Consulta financiera";
  return sanitizeTitle(line) || "Consulta financiera";
}

async function requestTitle(
  cfg: AIConfig,
  question: string,
  answer: string,
  maxTokens: number,
): Promise<string> {
  const messages: ChatMessage[] = [
    { role: "system", content: TITLE_PROMPT },
    {
      role: "user",
      content:
        `Consulta del usuario:\n${String(question || "").slice(0, 4000)}\n\n` +
        `Respuesta del coach:\n${String(answer || "").slice(0, 1200)}`,
    },
  ];
  const raw = await sendChat(
    new AIConfig({
      provider: cfg.provider,
      base_url: cfg.base_url,
      model: cfg.model,
      api_key: cfg.api_key,
      temperature: 0.2,
      max_tokens: maxTokens,
      include_note: false,
      claude_path: cfg.claude_path,
      claude_timeout_s: cfg.claude_timeout_s,
    }),
    messages,
  );
  return sanitizeTitle(raw);
}

export function financeCoachApi(app: AppState) {
  const aiCfg = (): AIConfig => AIConfig.fromDict(AppConfig.get_ai_config());
  const store = (): ConversationStore =>
    new ConversationStore(AppConfig.get_finance_coach_conversations_dir());

  const streams = new Map<string, AbortController>();

  const emit = (data: Record<string, unknown>): void => {
    const win = app.window as
      | { webContents?: { send: (channel: string, payload: unknown) => void } }
      | null;
    win?.webContents?.send("nv-ai-stream", data);
  };

  const getContextData = (): FinanceContextData => {
    const fm = app.mgrs().finances;
    const today = new Date();
    const year = today.getFullYear();
    const monthIndex = today.getMonth();
    const monthLabel = MONTH_NAMES[monthIndex] || `Mes ${monthIndex + 1}`;

    const [thisMonth] = fm.compareMonth(year, monthIndex + 1);
    const budgetCents = fm.budgetMonth();

    const totalDays = new Date(year, monthIndex + 1, 0).getDate();
    const daysElapsed = Math.max(1, today.getDate());
    const spentCents = thisMonth?.gasto ?? 0;
    const dailyAvg = Math.round(spentCents / daysElapsed);
    const projected = dailyAvg * totalDays;

    let paceStatus: "under" | "over" | "on_track" = "on_track";
    if (budgetCents > 0) {
      if (projected > budgetCents) paceStatus = "over";
      else if (projected < budgetCents * 0.9) paceStatus = "under";
    }

    const monthPairs = fm.month(year, monthIndex + 1);
    const catMap = new Map(fm.categories(null, true).map((c) => [c.id, c.name]));

    const spentByCat = FinanceManager.byCategory(monthPairs, "gasto");
    const catSpent = new Map<string, number>(Object.entries(spentByCat));

    const categories = fm.categories(null, true).map((c) => ({
      name: c.name,
      kind: c.kind as "gasto" | "ingreso",
      budget_cents: c.budget_cents || undefined,
      spent_cents: catSpent.get(c.id) ?? 0,
    }));

    const goals = fm.goals(true).map((g) => ({
      name: g.name,
      target_cents: g.target_cents,
      saved_cents: fm.saved(g.id),
    }));

    const recurrents = fm.recurrents().map((r) => ({
      what: r.what,
      amount_cents: r.amount_cents,
      type: r.type,
      frequency: r.rule?.frequency || "mensual",
    }));

    const accountNames = new Map(fm.accounts(true).map((a) => [a.id, String(a.name || "")]));
    const hasReceipt = (m: Record<string, any>): boolean => Array.isArray(m.attachments) && m.attachments.length > 0;

    // Rolling window so the coach can search purchases across recent months.
    const windowStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (MOVEMENT_WINDOW_DAYS - 1));
    const windowPairs = fm.range(windowStart, today);
    const newestFirst = [...windowPairs].sort(([a], [b]) => b.getTime() - a.getTime());
    const truncated = newestFirst.length > MAX_COACH_MOVEMENTS;
    let itemBudget = MAX_COACH_RECEIPT_ITEMS;
    const itemsOf = (m: Record<string, any>): FinanceMovementSummary["items"] => {
      const raw = sanitizeReceiptItems(m.receipt_items).slice(0, MAX_ITEMS_PER_MOVEMENT);
      if (raw.length === 0 || itemBudget <= 0) return undefined;
      const kept = raw.slice(0, itemBudget);
      itemBudget -= kept.length;
      return kept.map((it) => ({
        name: it.name,
        amount_cents: it.amount_cents,
        ...(it.category ? { category: catMap.get(it.category) || it.category } : {}),
      }));
    };
    const movements: FinanceMovementSummary[] = newestFirst.slice(0, MAX_COACH_MOVEMENTS).map(([d, m]) => {
      const items = itemsOf(m); // consumes the shared item budget, so call it once per movement
      return {
        ...(m.id ? { id: String(m.id) } : {}),
        date: todayIso(d),
        type: String(m.type || "gasto"),
        what: String(m.what || "Movimiento"),
        amount_cents: Number(m.amount_cents) || 0,
        category: m.category ? (catMap.get(m.category) || m.category) : undefined,
        account: m.account_id ? accountNames.get(String(m.account_id)) || undefined : undefined,
        ...(hasReceipt(m) ? { receipt: true } : {}),
        ...(items ? { items } : {}),
      };
    });

    const monthlyHistory: FinanceMonthSummary[] = [];
    for (let i = HISTORY_MONTHS - 1; i >= 0; i--) {
      const ref = new Date(year, monthIndex - i, 1);
      const pairs = fm.month(ref.getFullYear(), ref.getMonth() + 1);
      if (i > 0 && pairs.length === 0) continue;
      const t = totalsOf(pairs.map(([, m]) => m));
      const spentBy = FinanceManager.byCategory(pairs, "gasto");
      monthlyHistory.push({
        month: `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}`,
        income_cents: t.ingreso,
        spent_cents: t.gasto,
        saved_cents: t.ahorro,
        balance_cents: t.balance,
        receipt_count: pairs.reduce((n, [, m]) => n + (Array.isArray(m.attachments) ? m.attachments.length : 0), 0),
        top_categories: Object.entries(spentBy)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 5)
          .map(([id, spent]) => ({ name: catMap.get(id) || id, spent_cents: spent })),
      });
    }

    const accBal = fm.accountBalances(false);
    const accounts = accBal.accounts.map((a) => ({
      name: String(a.name || "Cuenta"),
      type: String(a.type || "banco"),
      balance_cents: Number(a.balance_cents) || 0,
      credit_limit_cents: Number(a.credit_limit_cents) || undefined,
    }));

    const todayStr = todayIso(today);
    const budgetOverview = computeBudgetOverview(fm, todayStr);
    const forecast = computeWealthForecast(fm, { today: todayStr, months: 6, horizon_days: 30 });
    const execDash = computeExecutiveDashboard(fm, todayStr);

    return {
      currency: fm.currency() || "$",
      monthLabel,
      monthTotals: {
        spent_cents: spentCents,
        income_cents: thisMonth?.ingreso ?? 0,
        saved_cents: thisMonth?.ahorro ?? 0,
        balance_cents: thisMonth?.balance ?? 0,
      },
      budget_cents: budgetCents,
      pace: {
        daysElapsed,
        totalDays,
        dailyAverageCents: dailyAvg,
        projectedMonthEndCents: projected,
        status: paceStatus,
      },
      categories,
      goals,
      recurrents,
      movements,
      movementsWindow: { from: todayIso(windowStart), to: todayIso(today), truncated },
      monthlyHistory,
      netWorth: {
        assets_cents: accBal.summary.assets_cents,
        liabilities_cents: accBal.summary.liabilities_cents,
        net_worth_cents: accBal.summary.net_worth_cents,
      },
      accounts,
      safeToSpend: {
        safe_today_cents: budgetOverview.safe_to_spend.safe_today_cents,
        safe_month_cents: budgetOverview.safe_to_spend.safe_month_cents,
        committed_upcoming_cents: budgetOverview.safe_to_spend.committed_upcoming_cents,
        basis: budgetOverview.safe_to_spend.basis,
        status: budgetOverview.safe_to_spend.status,
      },
      upcomingDueCount: budgetOverview.upcoming.length,
      ...(forecast.cash_flow.has_accounts
        ? {
            cashFlow30d: {
              ending_balance_cents: forecast.cash_flow.ending_balance_cents,
              net_change_cents: forecast.cash_flow.net_change_cents,
              goes_negative: forecast.cash_flow.goes_negative,
              first_negative_date: forecast.cash_flow.first_negative_date,
            },
          }
        : {}),
      ...(forecast.debt_plan.debts.length > 0
        ? {
            debtSummary: {
              total_debt_cents: forecast.debt_plan.total_debt_cents,
              avalanche_months: forecast.debt_plan.avalanche.months_to_free,
              avalanche_interest_cents: forecast.debt_plan.avalanche.total_interest_cents,
              interest_saved_cents: forecast.debt_plan.interest_saved_cents,
              ...(forecast.debt_plan.avalanche.unpayable ? { unpayable: true } : {}),
            },
          }
        : {}),
      ...(execDash.anomalies.length > 0
        ? { anomalies: execDash.anomalies.slice(0, 3).map((a) => ({ title: a.title, detail: a.detail })) }
        : {}),
      ...(forecast.net_worth_history.has_accounts && forecast.net_worth_history.points.length > 1
        ? {
            wealthTrend: {
              months: forecast.net_worth_history.points.length,
              from_cents: forecast.net_worth_history.points[0]!.net_worth_cents,
              to_cents: forecast.net_worth_history.current_net_worth_cents,
              delta_pct: forecast.net_worth_history.delta_pct,
            },
          }
        : {}),
      executive: {
        savings_rate_pct: execDash.savings.month_savings_rate_pct,
        runway_months: execDash.runway.runway_months,
        anomaly_count: execDash.anomalies.length,
      },
    };
  };

  return {
    fin_coach_context(): FinanceContextData {
      return getContextData();
    },

    fin_coach_conversations(): ConversationMeta[] {
      return store().list();
    },

    fin_coach_conversation_get(id: string): Conversation | null {
      return store().get(String(id || ""));
    },

    fin_coach_conversation_save(
      id: string | null,
      messages: unknown,
      model = "",
      title = "",
    ): Conversation {
      return store().save(id ? String(id) : null, { messages, model, title });
    },

    fin_coach_conversation_rename(id: string, title: string): Conversation {
      const conv = store().rename(String(id || ""), String(title || ""));
      if (!conv) throw new ApiError("Esa conversación del coach financiero ya no existe.");
      return conv;
    },

    fin_coach_conversation_delete(id: string): Record<string, unknown> {
      return { ok: store().remove(String(id || "")) };
    },

    async fin_coach_ai_title(
      id: string,
      question: string,
      answer = "",
    ): Promise<Record<string, unknown>> {
      const conv = store().get(String(id || ""));
      if (!conv) throw new ApiError("Esa conversación ya no existe.");
      const fallback = titleFallback(question);
      const cfg = aiCfg();

      if (!cfg.is_bridge) {
        let lastError = "";
        for (const budget of TITLE_BUDGETS) {
          try {
            const title = await requestTitle(cfg, question, answer, budget);
            if (title.length >= 3) {
              store().rename(conv.id, title);
              return { title, fallback: false };
            }
            lastError = "respuesta vacía";
          } catch (e) {
            lastError = (e as Error).message;
          }
        }
        store().rename(conv.id, fallback);
        return { title: fallback, fallback: true, error: lastError };
      }

      store().rename(conv.id, fallback);
      return { title: fallback, fallback: true };
    },

    async fin_coach_chat_stream(
      streamId: string,
      history: unknown,
      question: string,
    ): Promise<Record<string, unknown>> {
      const id = String(streamId || "");
      if (!id) throw new ApiError("ID de stream requerido.");
      if (!Array.isArray(history)) throw new ApiError("Historial inválido.");
      const q = String(question || "").trim().slice(0, MAX_TEXT);
      if (!q) throw new ApiError("Escribe una consulta financiera.");

      const contextData = getContextData();
      const systemPrompt = buildFinanceCoachPrompt(contextData);

      const messages: ChatMessage[] = [{ role: "system", content: systemPrompt }];

      for (const m of history.slice(-MAX_HISTORY)) {
        if (m && typeof m === "object") {
          const role = (m as Record<string, unknown>).role;
          if (role === "user" || role === "assistant") {
            messages.push({
              role,
              content: String((m as Record<string, unknown>).content || "").slice(0, MAX_TEXT),
            });
          }
        }
      }

      messages.push({ role: "user", content: q });

      const cfg = aiCfg();

      if (cfg.is_bridge) {
        return {
          bridge: true,
          prompt: buildBridgePrompt(messages),
          url: BRIDGE_URLS[cfg.provider] ?? "",
          label: cfg.info.label,
        };
      }

      const controller = new AbortController();
      streams.set(id, controller);
      emit({ id, type: "start" });

      try {
        const reply = await streamChat(cfg, messages, {
          signal: controller.signal,
          onDelta: (text) => emit({ id, type: "delta", text }),
          onThinking: (text) => emit({ id, type: "thinking", text }),
        });
        const stopped = controller.signal.aborted;
        emit({ id, type: "done", stopped });
        return { reply, stopped };
      } catch (e) {
        const message = e instanceof AIError ? e.message : String(e);
        emit({ id, type: "error", message });
        throw new ApiError(message);
      } finally {
        streams.delete(id);
      }
    },

    _shutdown_finance_coach(): void {
      for (const controller of streams.values()) controller.abort();
      streams.clear();
    },

    fin_coach_chat_cancel(streamId: string): Record<string, unknown> {
      const id = String(streamId || "");
      const controller = streams.get(id);
      if (!controller) return { ok: false };
      controller.abort();
      streams.delete(id);
      return { ok: true };
    },
  };
}
