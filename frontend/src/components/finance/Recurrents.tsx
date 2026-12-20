// Recurrentes: gastos e ingresos que se materializan solos cada día.

import { Pencil, Plus, Repeat as RepeatIcon, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { addDays } from "../../lib/habits";
import { formatMoney } from "../../lib/money";
import { parseRepeat, shortDate, todayIso, type Repeat } from "../../lib/tasks";
import type { FinRecurring, MovementType } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { RepeatPicker } from "../common/RepeatPicker";
import { EmptyState, IconChip, ProgressBar } from "../common/kit";
import { cn, confirmAction } from "../ui";
import { MoneyInput, TYPE_COLOURS, TYPE_LABELS } from "./parts";
import { monthlySigned } from "./Sheets";

export function ruleText(rule: string): string {
  const r = parseRepeat(rule);
  if (r.kind === "daily") return "Todos los días";
  if (r.kind === "every") return `Cada ${r.every} días`;
  if (r.kind === "monthly" && r.monthDays.length) return `Cada mes el día ${r.monthDays.join(", ")}`;
  const names = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
  if (r.kind === "weekly" && r.weekdays.length) return `Cada ${r.weekdays.map((d) => names[d]).join(", ")}`;
  if (r.kind === "workdays") return "Días hábiles";
  return "Sin repetición";
}

function matchesOn(r: Repeat, iso: string, anchor: string): boolean {
  const dt = new Date(`${iso}T12:00:00`);
  switch (r.kind) {
    case "daily":
      return true;
    case "every": {
      const diff = Math.round((dt.getTime() - new Date(`${anchor}T12:00:00`).getTime()) / 86400000);
      return diff >= 0 && diff % Math.max(2, r.every) === 0;
    }
    case "weekly":
    case "workdays": {
      const wd = (dt.getDay() + 6) % 7;
      return r.kind === "workdays" ? wd < 5 : r.weekdays.includes(wd);
    }
    case "monthly":
      return r.monthDays.includes(dt.getDate());
    default:
      return false;
  }
}

/** Próximas fechas que genera la regla (para previsualizar en el diálogo). */
export function nextDates(rule: string, start: string, count = 3): string[] {
  const r = parseRepeat(rule);
  if (r.kind === "none") return [];
  const today = todayIso();
  const anchor = start || today;
  const out: string[] = [];
  const cur = anchor > today ? anchor : today;
  for (let i = 0; i < 400 && out.length < count; i++) {
    const iso = addDays(cur, i);
    if (iso < anchor) continue;
    if (matchesOn(r, iso, anchor)) out.push(iso);
  }
  return out;
}

export function RecurringDialog() {
  const editing = useFinance((s) => s.recurringEditing);
  const setEditing = useFinance((s) => s.setRecurringEditing);
  const meta = useFinance((s) => s.meta);
  const changed = useFinance((s) => s.changed);
  const toast = useApp((s) => s.toast);
  const [f, setF] = useState<Partial<FinRecurring>>({});
  useEffect(() => {
    if (!editing) return;
    const cur: Partial<FinRecurring> = { type: "gasto", amount_cents: 0, what: "", rule: "daily", start: todayIso(), end: "", archived: false };
    setF(cur);
    if (editing.id) {
      api.finRecurringList()
        .then((list) => {
          const r = list.find((x) => x.id === editing.id);
          if (r) setF({ ...r });
          else {
            toast("error", "Ese recurrente ya no existe.");
            setEditing(null);
          }
        })
        .catch((e) => {
          toast("error", (e as Error).message);
          setEditing(null);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  if (!editing) return null;
  const set = (p: Partial<FinRecurring>) => setF((x) => ({ ...x, ...p }));
  const kind = (f.type ?? "gasto") as MovementType;
  const cats = (meta?.categories ?? []).filter((c) => c.kind === (kind === "ingreso" ? "ingreso" : "gasto") && !c.archived);
  const activeAccounts = (meta?.accounts ?? []).filter((a) => !a.archived);
  const save = async () => {
    if (!f.amount_cents) return toast("error", "Escribe un importe mayor que cero.");
    try {
      await api.finRecurringSave(editing.id, {
        type: kind, amount_cents: f.amount_cents, what: f.what ?? "", category: kind === "gasto" || kind === "ingreso" ? f.category ?? "" : "",
        goal: kind === "ahorro" || kind === "retiro" ? f.goal ?? "" : "",
        ...(f.account_id ? { account_id: f.account_id } : { account_id: "" }),
        rule: f.rule ?? "daily",
        start: f.start ?? todayIso(), end: f.end ?? "", archived: Boolean(f.archived),
      });
      setEditing(null);
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  return (
    <Modal title={editing.id ? "Editar recurrente" : "Nuevo recurrente"} onClose={() => setEditing(null)} width={520}
      footer={<>
        {editing.id && <GhostButton danger onClick={async () => {
          if (!(await confirmAction("Eliminar recurrente", "No borra los movimientos ya creados, solo deja de generar.", "Eliminar", true))) return;
          try {
            await api.finRecurringDelete(editing.id);
            setEditing(null);
            await changed();
          } catch (e) {
            toast("error", (e as Error).message);
          }
        }}><Trash2 size={13} /> Eliminar</GhostButton>}
        <span className="flex-1" /><GhostButton onClick={() => setEditing(null)}>Cancelar</GhostButton>
        <PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton></>}>
      <div className="flex gap-1.5">
        {(["gasto", "ingreso", "ahorro", "retiro"] as const).map((t) => (
          <button key={t} type="button" onClick={() => set({ type: t })}
            className={cn("flex-1 rounded-lg border px-2 py-1.5 text-[12.5px]", kind === t ? "text-text" : "border-line text-dim hover:bg-hover")}
            style={kind === t ? { borderColor: TYPE_COLOURS[t], background: `color-mix(in srgb, ${TYPE_COLOURS[t]} 15%, transparent)` } : undefined}>
            {TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <Field label="Importe"><MoneyInput label="Importe" value={f.amount_cents || null} onChange={(c) => set({ amount_cents: c ?? 0 })} autoFocus className="w-full text-[18px]" onEnter={() => void save()} /></Field>
      <Field label="Detalle"><input className={input} value={f.what ?? ""} placeholder="p. ej. Arriendo" onChange={(e) => set({ what: e.target.value })} /></Field>
      {kind === "gasto" || kind === "ingreso" ? (
        <Field label="Categoría">
          <select className={input} value={f.category ?? ""} onChange={(e) => set({ category: e.target.value })}>
            <option value="">Sin categoría</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
        </Field>
      ) : (
        <Field label="Meta">
          <select className={input} value={f.goal ?? ""} onChange={(e) => set({ goal: e.target.value })}>
            <option value="">Ahorro general</option>
            {(meta?.goals ?? []).map((g) => <option key={g.id} value={g.id}>{g.icon} {g.name}</option>)}
          </select>
        </Field>
      )}
      {activeAccounts.length > 0 && (
        <Field label="Cuenta (opcional)">
          <select className={input} value={f.account_id ?? ""} onChange={(e) => set({ account_id: e.target.value })}>
            <option value="">Sin cuenta</option>
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.icon ? `${a.icon} ` : ""}{a.name}</option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Se repite"><RepeatPicker value={f.rule ?? "daily"} onChange={(rule) => set({ rule: rule || "daily" })} /></Field>
      {(() => {
        const upcoming = nextDates(f.rule ?? "daily", f.start || todayIso());
        return upcoming.length ? (
          <p className="text-[11.5px] text-faint">Próximas: {upcoming.map(shortDate).join(" · ")}</p>
        ) : (
          <p className="text-[11.5px] text-faint">Esta regla no genera fechas.</p>
        );
      })()}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Desde"><input type="date" aria-label="Desde" className={input} value={f.start ?? ""} onChange={(e) => set({ start: e.target.value })} /></Field>
        <Field label="Hasta (opcional)"><input type="date" aria-label="Hasta" className={input} value={f.end ?? ""} onChange={(e) => set({ end: e.target.value })} /></Field>
      </div>
      {editing.id && (
        <label className="flex items-center gap-2 text-[12.5px] text-dim">
          <input type="checkbox" checked={Boolean(f.archived)} onChange={(e) => set({ archived: e.target.checked })} />
          Pausado (no genera, se conserva)
        </label>
      )}
      <p className="text-[11.5px] text-faint">Se crea solo al abrir Finanzas. Los movimientos generados dicen «Automático» y se editan como cualquiera.</p>
    </Modal>
  );
}

export function Recurrents() {
  const meta = useFinance((s) => s.meta);
  const setEditing = useFinance((s) => s.setRecurringEditing);
  const version = useFinance((s) => s.version);
  const toast = useApp((s) => s.toast);
  const [list, setList] = useState<FinRecurring[] | null>(null);
  useEffect(() => {
    api.finRecurringList().then(setList).catch((e) => toast("error", (e as Error).message));
  }, [version, toast]);
  const today = todayIso();
  const activeList = (list ?? []).filter((r) => !r.archived && (!r.end || r.end >= today));
  const netMonth = activeList.reduce((a, r) => a + monthlySigned(r.rule, r.type, r.amount_cents), 0);
  const monthlyExpense = activeList
    .filter((r) => r.type === "gasto")
    .reduce((a, r) => a + Math.abs(monthlySigned(r.rule, r.type, r.amount_cents)), 0);
  const annualExpense = monthlyExpense * 12;
  const monthlyIncome = activeList
    .filter((r) => r.type === "ingreso")
    .reduce((a, r) => a + Math.abs(monthlySigned(r.rule, r.type, r.amount_cents)), 0);
  const GROUPS: { type: MovementType; title: string }[] = [
    { type: "ingreso", title: "Ingresos" },
    { type: "gasto", title: "Gastos" },
    { type: "ahorro", title: "Ahorro" },
    { type: "retiro", title: "Retiros" },
  ];
  const pausedCount = (list ?? []).filter((r) => r.archived).length;
  const coverage = monthlyIncome > 0 ? monthlyExpense / monthlyIncome : null;
  const biggest = activeList
    .filter((r) => r.type === "gasto")
    .reduce<FinRecurring | null>((m, r) => (!m || r.amount_cents > m.amount_cents ? r : m), null);
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconChip colour="var(--nv-accent)"><RepeatIcon size={16} /></IconChip>
        <div>
          <h1 className="text-[21px] font-semibold leading-tight text-text">Recurrentes</h1>
          <p className="text-[12px] text-faint">
            Arriendo, salario, suscripciones: se materializan solos al abrir Finanzas.
          </p>
        </div>
        <span className="flex-1" />
        <PrimaryButton onClick={() => setEditing({ id: "" })}><Plus size={14} /> Nuevo recurrente</PrimaryButton>
      </div>
      {(list?.length ?? 0) > 0 && (
        <div data-recurrents-summary className="space-y-2">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-sm lg:grid-cols-4">
            {[
              { label: "Gasto fijo / mes", value: formatMoney(monthlyExpense, meta?.currency), sub: biggest ? `Mayor: ${biggest.what || "—"}` : "", colour: monthlyExpense > 0 ? TYPE_COLOURS.gasto : undefined },
              { label: "Costo anualizado", value: formatMoney(annualExpense, meta?.currency), sub: "gasto fijo × 12", colour: annualExpense > 0 ? TYPE_COLOURS.gasto : undefined },
              { label: "Ingreso fijo / mes", value: formatMoney(monthlyIncome, meta?.currency), sub: "se acredita solo", colour: monthlyIncome > 0 ? TYPE_COLOURS.ingreso : undefined },
              { label: "Activos", value: String(activeList.length), sub: pausedCount ? `${pausedCount} en pausa` : "ninguno en pausa", colour: undefined },
            ].map((t) => (
              <div key={t.label} className="bg-card px-4 py-2.5">
                <div className="text-[10.5px] font-medium uppercase tracking-wide text-faint">{t.label}</div>
                <div className="truncate font-mono text-[17px] font-semibold text-text" style={t.colour ? { color: t.colour } : undefined}>{t.value}</div>
                <div className="truncate text-[11px] text-faint">{t.sub}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-card px-4 py-2">
            <p className="text-[13px] text-text">Fijos al mes: <b className="font-mono">{formatMoney(netMonth, meta?.currency, true)}</b></p>
            {coverage !== null && (
              <div className="flex min-w-[220px] flex-1 items-center gap-2 text-[11.5px] text-faint">
                <span className="whitespace-nowrap">Los gastos fijos consumen {Math.round(coverage * 100)}% del ingreso fijo</span>
                <ProgressBar value={monthlyExpense} max={monthlyIncome} height={6} label="Gasto fijo sobre ingreso fijo" className="flex-1" />
              </div>
            )}
          </div>
        </div>
      )}
      {!list?.length && (
        <EmptyState icon={<RepeatIcon size={22} />} title="Nada que se repita." hint="Crea el arriendo, por ejemplo." />
      )}
      {GROUPS.map((g) => {
        const rows = (list ?? []).filter((r) => r.type === g.type);
        if (!rows.length) return null;
        const subtotal = rows.filter((r) => !r.archived).reduce((a, r) => a + Math.abs(monthlySigned(r.rule, r.type, r.amount_cents)), 0);
        return (
          <section key={g.type} className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
            <header className="flex items-center gap-2 border-b border-line bg-surface/60 px-3 py-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: TYPE_COLOURS[g.type] }} />
              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-dim">{g.title}</span>
              <span className="text-[11px] text-faint">{rows.length}</span>
              <span className="flex-1" />
              <span className="font-mono text-[11.5px] text-dim">{formatMoney(subtotal, meta?.currency)} / mes</span>
            </header>
            <div className="divide-y divide-line">
              {rows.map((r) => {
                const next = r.archived ? [] : nextDates(r.rule, r.start || today, 1);
                const monthly = Math.abs(monthlySigned(r.rule, r.type, r.amount_cents));
                return (
                  <button key={r.id} type="button" data-recurring-row onClick={() => setEditing({ id: r.id })}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover" style={{ opacity: r.archived ? 0.55 : 1 }}>
                    <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: TYPE_COLOURS[r.type] }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-text">{r.what || "—"}</span>
                      <span className="block text-[11px] text-faint">
                        {ruleText(r.rule)}
                        {next[0] ? ` · próximo ${shortDate(next[0])}` : ""}
                        {r.end ? ` · hasta ${shortDate(r.end)}` : ""}
                      </span>
                    </span>
                    {r.archived && <span className="rounded-full border border-line px-1.5 py-0.5 text-[10.5px] text-faint">pausado</span>}
                    <span className="text-right">
                      <span className="block font-mono text-[12.5px] text-text">{r.type === "gasto" ? "-" : r.type === "ingreso" ? "+" : ""}{formatMoney(r.amount_cents, meta?.currency)}</span>
                      <span className="block font-mono text-[10.5px] text-faint">≈ {formatMoney(monthly, meta?.currency)} / mes</span>
                    </span>
                    <span className="text-faint"><Pencil size={12} /></span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
