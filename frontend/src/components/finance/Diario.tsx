// Diario: one day's movements, quick entry and the savings checks due that day.

import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Paperclip,
  Plus,
  Upload,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { MONTHS_ES } from "../../lib/calendar";
import { matchAutoRule } from "../../core/financeRules";
import { addDays } from "../../lib/habits";
import { formatMoney } from "../../lib/money";
import { shortDate, todayIso } from "../../lib/tasks";
import type { FinCategory, FinCheck, FinRule, FinSafeToSpend, Movement, MovementType } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { DeltaBadge, IconChip, ProgressBar } from "../common/kit";
import { cn, confirmAction } from "../ui";
import { MoneyInput, MovementTable, totals, TYPE_COLOURS, TYPE_LABELS, type GroupedRow } from "./parts";

const WEEKDAY = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export function Diario() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const edit = useFinance((s) => s.edit);
  const setView = useFinance((s) => s.setView);
  const setCategoryEditing = useFinance((s) => s.setCategoryEditing);
  const setImportOpen = useFinance((s) => s.setImportOpen);
  const setExportOpen = useFinance((s) => s.setExportOpen);
  const setReceiptScannerOpen = useFinance((s) => s.setReceiptScannerOpen);
  const changed = useFinance((s) => s.changed);
  const lastAccountId = useFinance((s) => s.lastAccountId);
  const setLastAccountId = useFinance((s) => s.setLastAccountId);
  const toast = useApp((s) => s.toast);
  const [day, setDay] = useState(todayIso());
  const [list, setList] = useState<Movement[]>([]);
  const [checks, setChecks] = useState<FinCheck[]>([]);
  const [q, setQ] = useState<{ type: MovementType; amount: number | null; what: string; category: string; account_id: string }>({
    type: "gasto", amount: null, what: "", category: "", account_id: "",
  });
  const [hint, setHint] = useState("Escribe el importe, en qué y Enter");
  const [month, setMonth] = useState<{ spent: number; budget: number; label: string } | null>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<number | null>(null);
  const [categoryBudgets, setCategoryBudgets] = useState<Array<{ category: FinCategory; used: number; budget: number }>>([]);
  const [showCategoryBudgets, setShowCategoryBudgets] = useState(false);
  const [safeToday, setSafeToday] = useState<FinSafeToSpend | null>(null);
  const [rules, setRules] = useState<FinRule[]>([]);
  const [week, setWeek] = useState<Array<{ date: string; spent: number }>>([]);

  useEffect(() => {
    let active = true;
    const rp = api.finRulesGet?.();
    if (rp) {
      rp.then((r) => {
        if (active) setRules(r.rules ?? []);
      }).catch(() => {
        if (active) setRules([]);
      });
    } else {
      setRules([]);
    }
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => {
    let active = true;
    api.finDiarioBundle(day)
      .then((b) => {
        if (!active) return;
        setList(b.movements);
        setChecks(b.checks);
        setCategoryBudgets(b.budgets ?? []);
        const d = new Date(`${day}T12:00:00`);
        setMonth({
          spent: b.month.gasto,
          budget: b.budget,
          label: `${MONTHS_ES[d.getMonth()]!.charAt(0).toUpperCase()}${MONTHS_ES[d.getMonth()]!.slice(1)}`,
        });
      })
      .catch((e) => {
        if (!active) return;
        toast("error", (e as Error).message);
        setMonth(null);
      });
    const ovPromise = api.finBudgetOverview?.(day);
    if (ovPromise) {
      ovPromise
        .then((ov) => {
          if (active) setSafeToday(ov.safe_to_spend);
        })
        .catch(() => {
          if (active) setSafeToday(null);
        });
    } else {
      setSafeToday(null);
    }
    return () => {
      active = false;
    };
  }, [day, version, toast]);

  // Last 7 days of spending (ending on the selected day) for the week strip.
  useEffect(() => {
    let active = true;
    const from = addDays(day, -6);
    void Promise.resolve(api.finRange?.(from, day))
      .then((ms) => {
        if (!active) return;
        const by: Record<string, number> = {};
        for (const m of ms ?? []) if (m.type === "gasto") by[m.date] = (by[m.date] ?? 0) + m.amount_cents;
        setWeek(Array.from({ length: 7 }, (_, i) => {
          const date = addDays(from, i);
          return { date, spent: by[date] ?? 0 };
        }));
      })
      .catch(() => {
        if (active) setWeek([]);
      });
    return () => {
      active = false;
    };
  }, [day, version]);

  const handleWhatChange = (val: string) => {
    let nextCat = q.category;
    let nextAccount = q.account_id;
    if (q.type === "gasto" || q.type === "ingreso") {
      const available = q.type === "gasto" ? expenseCats : incomeCats;
      const matched = matchAutoRule(rules, val, q.type);
      if (matched) {
        if (!nextCat && available.some((c) => c.id === matched.category)) {
          nextCat = matched.category;
        }
        if (!nextAccount && matched.account_id && activeAccounts.some((a) => a.id === matched.account_id)) {
          nextAccount = matched.account_id;
        }
      }
      if (!nextCat && val.trim().length >= 3) {
        const norm = val.toLowerCase().trim();
        const found = available.find((c) =>
          norm.includes(c.name.toLowerCase().trim()) || c.name.toLowerCase().trim().includes(norm),
        );
        if (found) nextCat = found.id;
      }
    }
    setQ({ ...q, what: val, category: nextCat, account_id: nextAccount });
  };

  const activeAccounts = (meta?.accounts ?? []).filter((a) => !a.archived);
  const selectedAccountId = q.account_id || (activeAccounts.some((a) => a.id === lastAccountId) ? lastAccountId : "");

  const quickSave = async () => {
    if (!q.amount) {
      setHint("Escribe un importe: 12.500, 12500 o 12,5k");
      return;
    }
    try {
      const isCatType = q.type === "gasto" || q.type === "ingreso";
      const matched = isCatType ? matchAutoRule(rules, q.what, q.type) : null;
      const attachTags =
        matched?.tags && matched.tags.length > 0 && (!matched.category || q.category === matched.category)
          ? matched.tags
          : undefined;
      await api.finAdd(day, {
        type: q.type,
        amount_cents: q.amount,
        what: q.what.trim(),
        category: isCatType ? q.category : "",
        ...(selectedAccountId ? { account_id: selectedAccountId } : {}),
        ...(attachTags ? { tags: attachTags } : {}),
        reason: "",
      });
      if (selectedAccountId) setLastAccountId(selectedAccountId);
      const savedMsg = `${TYPE_LABELS[q.type] || "Movimiento"} registrado: ${formatMoney(q.amount, meta?.currency)}${q.what.trim() ? ` · ${q.what.trim()}` : ""}`;
      setHint(`✓ ${savedMsg}`);
      toast("info", savedMsg);
      setQ({ type: q.type, amount: null, what: "", category: q.category, account_id: q.account_id });
      await changed();
    } catch (e) {
      setHint((e as Error).message);
    }
  };

  const saveBudget = async () => {
    try {
      await api.finBudgetSet(budgetDraft ?? 0);
      setBudgetOpen(false);
      setBudgetDraft(null);
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const toggleSaving = async (c: FinCheck, on: boolean) => {
    if (on) {
      edit({ day, kind: "ahorro", preset: { type: "ahorro", goal: c.goal.id, amount_cents: c.goal.suggested_cents || undefined, what: `Ahorro ${c.goal.name}` } });
      return;
    }
    if (!(await confirmAction("Quitar ahorro", `¿Quitar el ahorro para «${c.goal.name}» registrado en este periodo? Se eliminarán ${c.ids.length} movimiento${c.ids.length === 1 ? "" : "s"}.`, "Quitar", true))) return;
    try {
      const inRange = await api.finRange(c.first, c.last);
      await api.finDeleteMany(inRange.filter((m) => c.ids.includes(m.id)).map((m) => [m.date, m.id] as [string, string]));
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const sorted = [...list].sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99") || (a.created ?? "").localeCompare(b.created ?? ""));
  const t = totals(list);
  const rows: GroupedRow[] = sorted.map((m) => ({ kind: "data", m }));
  if (rows.length) rows.push({ kind: "total", label: "GASTOS DEL DÍA", amount: -t.gasto });
  const d = new Date(`${day}T12:00:00`);
  const expenseCats = (meta?.categories ?? []).filter((c) => c.kind === "gasto" && !c.archived);
  const incomeCats = (meta?.categories ?? []).filter((c) => c.kind === "ingreso" && !c.archived);
  const sel = cn(inputBase, "py-1.5");
  const dayNum = Math.max(1, d.getDate());
  const dailyAvg = month ? Math.round(month.spent / dayNum) : 0;
  const biggest = list.filter((m) => m.type === "gasto").sort((a, b) => b.amount_cents - a.amount_cents)[0];

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconChip colour="var(--nv-accent)" size={38}><CalendarDays size={19} /></IconChip>
        <div className="min-w-0">
          <h1 className="text-[21px] font-semibold leading-tight text-text">Diario</h1>
          <p className="text-[12.5px] capitalize text-dim" data-diario-headline>
            {WEEKDAY[d.getDay()]} {shortDate(day)}
            <span className="normal-case">
              {" · "}
              {list.length === 0
                ? "sin movimientos"
                : `${list.length} ${list.length === 1 ? "movimiento" : "movimientos"}`}
            </span>
          </p>
        </div>
        <span className="flex-1" />
        <div className="inline-flex overflow-hidden rounded-xl border border-line bg-card" role="group" aria-label="Cambiar de día">
          <GhostButton className="rounded-none border-0" onClick={() => setDay(addDays(day, -1))}>‹</GhostButton>
          <GhostButton className="rounded-none border-0 border-x border-line" onClick={() => setDay(todayIso())}>Hoy</GhostButton>
          <GhostButton className="rounded-none border-0" onClick={() => setDay(addDays(day, 1))}>›</GhostButton>
        </div>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <PrimaryButton onClick={() => edit({ day, kind: q.type })}>
          <Plus size={14} /> Nuevo movimiento
        </PrimaryButton>
        <span className="flex-1" />
        <GhostButton onClick={() => setReceiptScannerOpen(true)}><Camera size={13} /> Escanear factura</GhostButton>
        <GhostButton onClick={() => setImportOpen(true)}><Upload size={13} /> Importar extracto (CSV)</GhostButton>
        <GhostButton onClick={() => setExportOpen(true, "month")}><Download size={13} /> Exportar / Reporte</GhostButton>
      </div>
      <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">Registro rápido</span>
          <select aria-label="Tipo rápido" className={cn(sel, "w-auto")} value={q.type}
            onChange={(e) => setQ({ ...q, type: e.target.value as MovementType, category: "" })}>
            {(["gasto", "ingreso", "ahorro", "retiro"] as const).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
          </select>
          <MoneyInput label="Importe rápido" value={q.amount} onChange={(amount) => setQ({ ...q, amount })} className="w-32 py-1.5" onEnter={() => void quickSave()} />
          <input className={cn(sel, "min-w-[140px] flex-1")} placeholder="Detalle" value={q.what} onChange={(e) => handleWhatChange(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void quickSave()} />
          {(q.type === "gasto" || q.type === "ingreso") && (
            <div className="flex items-center gap-1">
              <select className={cn(sel, "max-w-[150px]")} value={q.category} onChange={(e) => setQ({ ...q, category: e.target.value })}>
                <option value="">Sin categoría</option>
                {(q.type === "gasto" ? expenseCats : incomeCats).map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
              </select>
              {/* El vault nace sin categorías: sin este enlace, todo movimiento
                  caía en «Sin categoría» y no había forma de arreglarlo aquí. */}
              <GhostButton title="Crear categoría" onClick={() => setCategoryEditing({ id: "", kind: q.type === "ingreso" ? "ingreso" : "gasto" })}>
                <Plus size={13} />
              </GhostButton>
            </div>
          )}
          {activeAccounts.length > 0 && (
            <select
              aria-label="Cuenta rápida"
              className={cn(sel, "max-w-[140px]")}
              value={selectedAccountId}
              onChange={(e) => setQ({ ...q, account_id: e.target.value })}
            >
              <option value="">Sin cuenta</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.icon ? `${a.icon} ` : ""}{a.name}</option>
              ))}
            </select>
          )}
          <GhostButton title="Abrir el formulario completo para adjuntar la factura"
            onClick={() => edit({ day, kind: q.type, preset: { type: q.type, amount_cents: q.amount ?? undefined, what: q.what, category: q.category, account_id: selectedAccountId || undefined },
              onSaved: () => setQ({ type: q.type, amount: null, what: "", category: q.category, account_id: q.account_id }) })}><Paperclip size={13} /></GhostButton>
          <PrimaryButton className="py-1 px-3 text-[12.5px]" onClick={() => void quickSave()}>Guardar ↵</PrimaryButton>
        </div>

        {/* Real-time category budget warning / feedback */}
        {(() => {
          if (q.type !== "gasto" || !q.category) return null;
          const bg = categoryBudgets.find((b) => b.category.id === q.category);
          if (!bg || bg.budget <= 0) return null;
          const draftCents = q.amount ?? 0;
          const totalProjected = bg.used + draftCents;
          const limit = bg.budget;
          const pct = limit > 0 ? totalProjected / limit : 0;
          const diff = limit - totalProjected;
          const isOver = totalProjected > limit;
          const isWarning = pct >= 0.8 && !isOver;

          if (isOver) {
            return (
              <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-1.5 text-[11.5px] text-red-400">
                <AlertTriangle size={14} className="flex-none text-red-400" />
                <span>
                  <b>{bg.category.icon} {bg.category.name}:</b> Este gasto supera tu tope mensual por <b className="font-mono text-red-300">{formatMoney(Math.abs(diff), meta?.currency)}</b> (Total: {formatMoney(totalProjected, meta?.currency)} de {formatMoney(limit, meta?.currency)})
                </span>
              </div>
            );
          }
          if (isWarning) {
            return (
              <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 text-[11.5px] text-amber-400">
                <AlertCircle size={14} className="flex-none text-amber-400" />
                <span>
                  <b>{bg.category.icon} {bg.category.name}:</b> Cerca del tope mensual ({Math.round(pct * 100)}%): llevas {formatMoney(totalProjected, meta?.currency)} de {formatMoney(limit, meta?.currency)} · Solo te quedan <b className="font-mono">{formatMoney(diff, meta?.currency)}</b>
                </span>
              </div>
            );
          }
          return (
            <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20 px-3 py-1.5 text-[11.5px] text-emerald-400">
              <CheckCircle2 size={14} className="flex-none text-emerald-400" />
              <span>
                <b>{bg.category.icon} {bg.category.name}:</b> Dentro de presupuesto ({Math.round(pct * 100)}%): {formatMoney(totalProjected, meta?.currency)} de {formatMoney(limit, meta?.currency)} · Quedan <b className="font-mono">{formatMoney(diff, meta?.currency)}</b>
              </span>
            </div>
          );
        })()}

        <p className={cn("mt-1.5 text-[11px]", hint.startsWith("✓") ? "text-mint font-medium" : "text-faint")}>{hint}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 2xl:grid-cols-4" data-diario-summary>
        <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
          <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Gastos</div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="whitespace-nowrap text-[22px] font-semibold leading-tight" style={{ color: TYPE_COLOURS.gasto }}>{formatMoney(t.gasto, meta?.currency)}</span>
            {dailyAvg > 0 && t.gasto > 0 && <DeltaBadge value={Math.round(((t.gasto - dailyAvg) / dailyAvg) * 100)} invert />}
          </div>
          <div className="text-[11px] text-faint">
            {dailyAvg > 0 ? `promedio diario del mes ${formatMoney(dailyAvg, meta?.currency)}` : "sin promedio aún"}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
          <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Ahorro</div>
          <div className="text-[22px] font-semibold leading-tight" style={{ color: TYPE_COLOURS.ahorro }}>{formatMoney(t.ahorro - t.retiro, meta?.currency)}</div>
          <div className="text-[11px] text-faint">{checks.length > 0 ? `${checks.filter((c) => c.checked).length} de ${checks.length} metas hoy` : "sin metas hoy"}</div>
        </div>
        <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
          <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Mayor gasto</div>
          <div className="truncate text-[22px] font-semibold leading-tight text-text">{biggest ? formatMoney(biggest.amount_cents, meta?.currency) : "—"}</div>
          <div className="truncate text-[11px] text-faint">{biggest ? biggest.what || TYPE_LABELS[biggest.type] : "sin gastos"}</div>
        </div>
        <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
          <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Movimientos</div>
          <div className="text-[22px] font-semibold leading-tight text-text">{list.length}</div>
          <div className="truncate text-[11px] text-faint">{list.filter((m) => m.attachments.length > 0).length} con factura adjunta</div>
        </div>
      </div>
      <MovementTable rows={rows} />
      </div>
      <aside className="space-y-4" data-diario-aside>
        {/* Month budget: ring + free today */}
        {month && month.budget > 0 && (() => {
          const pct = month.spent / month.budget;
          const over = pct >= 1;
          const hot = pct >= 0.8;
          const colour = over ? "var(--nv-danger)" : hot ? "#ff9632" : "var(--nv-mint)";
          const R = 44;
          const C = 2 * Math.PI * R;
          const catsWithBudget = categoryBudgets.filter((b) => b.budget > 0);
          return (
            <section className="space-y-3 rounded-2xl border border-line bg-card p-4 shadow-sm" data-diario-month>
              <div className="flex items-center gap-4">
                <svg width="104" height="104" viewBox="0 0 104 104" className="flex-none" role="img" aria-label={`Presupuesto de ${month.label}`}>
                  <circle cx="52" cy="52" r={R} fill="none" stroke="var(--nv-elevated)" strokeWidth="9" />
                  <circle cx="52" cy="52" r={R} fill="none" stroke={colour} strokeWidth="9" strokeLinecap="round"
                    strokeDasharray={`${Math.min(1, pct) * C} ${C}`} transform="rotate(-90 52 52)" />
                  <text x="52" y="56" textAnchor="middle" fontSize="19" fontWeight="600" fill={colour} className="font-mono">{Math.round(pct * 100)} %</text>
                </svg>
                <div className="min-w-0">
                  <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Presupuesto del mes</div>
                  <div className="text-[12px] text-dim">{month.label}: <b className="font-mono text-text">{formatMoney(month.spent, meta?.currency)}</b> de {formatMoney(month.budget, meta?.currency)}</div>
                  <div className="text-[11.5px] text-faint">
                    {over ? "Superaste el tope" : `Te quedan ${formatMoney(month.budget - month.spent, meta?.currency)}`}
                  </div>
                  <button type="button" onClick={() => { setBudgetDraft(month.budget); setBudgetOpen(true); }}
                    className="text-[11px] text-faint hover:text-text">cambiar</button>
                </div>
              </div>
              {safeToday && safeToday.basis !== "none" && (
                <button
                  type="button"
                  onClick={() => setView("presupuesto")}
                  className="flex w-full items-center gap-2 rounded-xl bg-surface/70 px-3 py-2 text-left text-[12.5px] text-dim transition-colors hover:text-text"
                >
                  <span className="whitespace-nowrap">
                    Libre hoy:{" "}
                    <b className="font-mono text-[15px]" style={{ color: safeToday.status === "over" ? "var(--nv-danger)" : safeToday.status === "tight" ? "#ff9632" : "var(--nv-mint)" }}>
                      {formatMoney(safeToday.safe_today_cents, meta?.currency, safeToday.safe_today_cents < 0)}
                    </b>
                  </span>
                  <span className="ml-auto whitespace-nowrap text-[11px]" title="Fijos pendientes del mes">Fijos: <b className="font-mono text-text">{formatMoney(safeToday.committed_upcoming_cents, meta?.currency)}</b></span>
                  <span className="text-[11px] font-medium text-accent">→</span>
                </button>
              )}
              {catsWithBudget.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowCategoryBudgets(!showCategoryBudgets)}
                    className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-dim transition-colors hover:bg-hover hover:text-text"
                  >
                    {showCategoryBudgets ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    <span>{catsWithBudget.length} categorías con tope</span>
                  </button>
                  {showCategoryBudgets && (
                    <div className="mt-2 space-y-2 border-t border-line/60 pt-2">
                      {catsWithBudget.map((b) => {
                        const bPct = b.budget > 0 ? b.used / b.budget : 0;
                        const bOver = bPct >= 1;
                        const bHot = bPct >= 0.8 && !bOver;
                        return (
                          <div key={b.category.id} className="space-y-1">
                            <div className="flex items-center justify-between text-[11.5px]">
                              <span className="truncate font-medium text-text">{b.category.icon} {b.category.name}</span>
                              <span className="font-mono text-[10.5px]" style={{ color: bOver ? "var(--nv-danger)" : bHot ? "#ff9632" : "var(--nv-dim)" }}>
                                {formatMoney(b.used, meta?.currency)} / {formatMoney(b.budget, meta?.currency)} · {Math.round(bPct * 100)}%
                              </span>
                            </div>
                            <ProgressBar value={b.used} max={b.budget} colour={bOver ? "#f2555a" : bHot ? "#ff9632" : "#4ade80"} height={5} label={`Tope de ${b.category.name}`} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })()}
        {month && month.budget <= 0 && !budgetOpen && (
          <div className="rounded-2xl border border-dashed border-line px-4 py-3">
            <button type="button" onClick={() => setBudgetOpen(true)} className="text-[12px] text-faint hover:text-text">
              Define tu presupuesto mensual →
            </button>
          </div>
        )}
        {budgetOpen && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card px-4 py-3">
            <span className="text-[12px] text-dim">Tope mensual de gasto</span>
            <MoneyInput label="Presupuesto mensual" value={budgetDraft} onChange={setBudgetDraft} className="w-36 py-1.5" onEnter={() => void saveBudget()} />
            <GhostButton onClick={() => void saveBudget()}>Guardar</GhostButton>
            <GhostButton onClick={() => setBudgetOpen(false)}>Cancelar</GhostButton>
          </div>
        )}
        {/* Last 7 days of spending */}
        {week.length > 0 && (() => {
          const max = Math.max(1, ...week.map((w) => w.spent));
          const total = week.reduce((a, w) => a + w.spent, 0);
          return (
            <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" data-diario-week>
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Últimos 7 días</span>
                <span className="font-mono text-[12px] text-dim">{formatMoney(total, meta?.currency)}</span>
              </div>
              <div className="flex h-20 items-end gap-1.5">
                {week.map((w) => {
                  const wd = new Date(`${w.date}T12:00:00`);
                  const selected = w.date === day;
                  return (
                    <button
                      key={w.date}
                      type="button"
                      title={`${shortDate(w.date)}: ${formatMoney(w.spent, meta?.currency)}`}
                      aria-label={`Ir al ${shortDate(w.date)}`}
                      onClick={() => setDay(w.date)}
                      className="group flex h-full flex-1 flex-col items-center justify-end gap-1"
                    >
                      <span
                        className="w-full rounded-t-md transition-opacity group-hover:opacity-100"
                        style={{
                          height: `${Math.max(w.spent > 0 ? 6 : 2, (w.spent / max) * 100)}%`,
                          background: selected ? "var(--nv-accent)" : TYPE_COLOURS.gasto,
                          opacity: selected ? 1 : 0.55,
                        }}
                      />
                      <span className={cn("text-[10px] uppercase", selected ? "font-semibold text-text" : "text-faint")}>{WEEKDAY[wd.getDay()]!.slice(0, 1)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-1.5 text-[11px] text-faint">Promedio {formatMoney(Math.round(total / 7), meta?.currency)} por día</div>
            </section>
          );
        })()}
      {checks.length > 0 && (
        <section className="rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">Ahorros de hoy</div>
          {checks.map((c) => {
            const period = c.goal.cadence.mode === "period" ? (c.goal.cadence.period === "week" ? " (esta semana)" : " (este mes)") : "";
            const pct = c.goal.target_cents ? Math.round((100 * c.pace.saved) / c.goal.target_cents) : 0;
            return (
              <label key={c.goal.id} className="flex flex-wrap items-center gap-2.5 py-1.5 text-[13px]">
                <input type="checkbox" checked={c.checked} style={{ accentColor: c.goal.colour }} aria-label={`Ahorro ${c.goal.name}`}
                  onChange={(e) => void toggleSaving(c, e.target.checked)} />
                <span className={c.checked ? "text-faint" : "text-text"}>{c.goal.icon} Ahorro {c.goal.name}{period}</span>
                {c.goal.suggested_cents > 0 && <span className="text-[12px] text-dim">— {formatMoney(c.goal.suggested_cents, meta?.currency)}</span>}
                <ProgressBar value={c.pace.saved} max={c.goal.target_cents} colour={c.goal.colour} height={5} label={`Avance de ${c.goal.name}`} className="ml-auto hidden w-28 sm:block" />
                <span className="text-[11px] text-faint">llevas {formatMoney(c.pace.saved, meta?.currency)} de {formatMoney(c.goal.target_cents, meta?.currency)} ({pct} %)</span>
              </label>
            );
          })}
        </section>
      )}
      </aside>
      </div>
    </div>
  );
}
