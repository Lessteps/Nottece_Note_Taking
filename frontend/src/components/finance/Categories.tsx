// Categorías: expense and income categories with a monthly budget.

import { ChevronDown, ChevronUp, Plus, Tags, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinCategory, FinRule, MovementType } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { ColourRow, Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { EmptyState, IconChip, ProgressBar, ratioTone } from "../common/kit";
import { cn, confirmAction } from "../ui";
import { MoneyInput } from "./parts";

const COLOURS = ["#f4511e", "#039be5", "#8e24aa", "#f6bf26", "#33b679", "#3f51b5", "#e67c73", "#7986cb", "#616161", "#0b8043"];

export function CategoryDialog() {
  const editing = useFinance((s) => s.categoryEditing);
  const setEditing = useFinance((s) => s.setCategoryEditing);
  const meta = useFinance((s) => s.meta);
  const changed = useFinance((s) => s.changed);
  const toast = useApp((s) => s.toast);
  const [f, setF] = useState<Partial<FinCategory>>({});
  useEffect(() => {
    if (!editing) return;
    const c = editing.id ? meta?.categories.find((x) => x.id === editing.id) : undefined;
    setF(c ? { ...c } : { name: "", icon: "", colour: COLOURS[0], kind: editing.kind, budget_month_cents: 0, rollover: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  if (!editing) return null;
  const save = async (extra: Partial<FinCategory> = {}) => {
    try {
      await api.finCategorySave(editing.id, { ...f, ...extra });
      setEditing(null);
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const remove = async () => {
    const c = meta?.categories.find((x) => x.id === editing.id);
    if (!(await confirmAction("Eliminar categoría",
      `¿Eliminar «${c?.name ?? "esta categoría"}»? Va a la papelera del vault. Los movimientos que la usaban se quedan sin categoría (no se borran). Si solo quieres dejar de verla, archívala.`,
      "Eliminar", true))) return;
    try {
      await api.finCategoryDelete(editing.id);
      setEditing(null);
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  return (
    <Modal title={editing.id ? "Editar categoría" : "Nueva categoría"} onClose={() => setEditing(null)} width={460}
      footer={<>
        {editing.id && <>
          <GhostButton danger={!f.archived} onClick={() => void save({ archived: !f.archived })}>{f.archived ? "Reactivar" : "Archivar"}</GhostButton>
          <GhostButton danger onClick={() => void remove()}>Eliminar</GhostButton>
        </>}
        <span className="flex-1" /><GhostButton onClick={() => setEditing(null)}>Cancelar</GhostButton><PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton></>}>
      <div className="grid grid-cols-[70px_1fr] gap-3">
        <Field label="Icono"><input className={input} value={f.icon ?? ""} placeholder="🐶" onChange={(e) => setF({ ...f, icon: e.target.value })} /></Field>
        <Field label="Nombre"><input autoFocus className={input} value={f.name ?? ""} placeholder="p. ej. Mascotas" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      </div>
      <Field label="Color"><ColourRow colours={COLOURS} value={f.colour ?? COLOURS[0]!} onChange={(colour) => setF({ ...f, colour })} /></Field>
      {!editing.id && (
        <Field label="Tipo">
          <div className="flex gap-1.5">
            {(["gasto", "ingreso"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setF({ ...f, kind: k })}
                aria-pressed={f.kind === k}
                className={cn("flex-1 rounded-lg border px-2 py-1.5 text-[12.5px]", f.kind === k ? "border-line-strong text-text" : "border-line text-dim hover:bg-hover")}>
                {k === "gasto" ? "Gasto" : "Ingreso"}
              </button>
            ))}
          </div>
        </Field>
      )}
      {f.kind === "gasto" && (
        <>
          <Field label="Presupuesto mensual"><MoneyInput label="Presupuesto mensual" value={f.budget_month_cents || null} onChange={(c) => setF({ ...f, budget_month_cents: c ?? 0 })} className="w-full" placeholder="Sin presupuesto" /></Field>
          <label className="flex items-center gap-2 text-[12.5px] text-dim">
            <input
              type="checkbox"
              checked={Boolean(f.rollover)}
              onChange={(e) => setF({ ...f, rollover: e.target.checked })}
            />
            Arrastrar saldo no gastado al mes siguiente (Rollover)
          </label>
        </>
      )}
    </Modal>
  );
}

export function Categories() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const setEditing = useFinance((s) => s.setCategoryEditing);
  const changed = useFinance((s) => s.changed);
  const toast = useApp((s) => s.toast);
  const [used, setUsed] = useState<Record<string, number>>({});
  const [rules, setRules] = useState<FinRule[]>([]);
  const [rulePattern, setRulePattern] = useState("");
  const [ruleType, setRuleType] = useState<"" | "gasto" | "ingreso">("gasto");
  const [ruleCategory, setRuleCategory] = useState("");
  const [ruleAccount, setRuleAccount] = useState("");
  const [ruleTags, setRuleTags] = useState("");
  useEffect(() => {
    const d = new Date();
    void api.finMonthExtras(d.getFullYear(), d.getMonth() + 1).then((x) => setUsed(Object.fromEntries(x.budgets.map((b) => [b.category.id, b.used])))).catch(() => undefined);
    // Income per category this month comes from the range.
    const first = `${todayIso().slice(0, 8)}01`;
    void api.finRange(first, todayIso()).then((ms) => {
      const inc: Record<string, number> = {};
      for (const m of ms) if (m.type === "ingreso" && m.category) inc[m.category] = (inc[m.category] ?? 0) + m.amount_cents;
      setUsed((u) => ({ ...u, ...inc }));
    }).catch(() => undefined);
    const rp = api.finRulesGet?.();
    if (rp) {
      rp.then((r) => setRules(r.rules ?? [])).catch(() => setRules([]));
    }
  }, [version]);
  const activeAccounts = (meta?.accounts ?? []).filter((a) => !a.archived);
  const availableRuleCats = (meta?.categories ?? []).filter((c) => !c.archived && (!ruleType || c.kind === ruleType));
  const saveRule = async () => {
    const pattern = rulePattern.trim();
    if (!pattern || !ruleCategory) {
      toast("error", "Escribe un patrón y elige una categoría.");
      return;
    }
    const tags = ruleTags.split(",").map((t) => t.trim()).filter(Boolean);
    try {
      await api.finRulesSave?.({
        pattern,
        category: ruleCategory,
        ...(ruleType ? { type: ruleType as MovementType } : {}),
        account_id: ruleAccount,
        tags,
      });
      setRulePattern("");
      setRuleCategory("");
      setRuleAccount("");
      setRuleTags("");
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const deleteRule = async (id: string) => {
    try {
      await api.finRulesDelete?.(id);
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const groups: Array<["gasto" | "ingreso", string]> = [["gasto", "Gastos"], ["ingreso", "Ingresos"]];
  const total = (meta?.categories ?? []).length;
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconChip colour="var(--nv-accent)"><Tags size={16} /></IconChip>
        <div>
          <h1 className="text-[21px] font-semibold leading-tight text-text">Categorías</h1>
          <p data-cat-headline className="text-[12px] text-faint">
            {total} {total === 1 ? "categoría" : "categorías"} · {(meta?.categories ?? []).filter((c) => c.kind === "gasto" && c.budget_month_cents).length} de gasto con tope mensual
          </p>
        </div>
        <span className="flex-1" />
        <PrimaryButton onClick={() => setEditing({ id: "", kind: "gasto" })}><Plus size={14} /> Nueva categoría</PrimaryButton>
      </div>
      {total === 0 && (
        <EmptyState icon={<Tags size={22} />} title="Aún no hay categorías." hint="Crea las tuyas: son las que aparecerán al registrar un gasto." />
      )}
      {groups.map(([kind, title]) => {
        const rows = (meta?.categories ?? []).filter((c) => c.kind === kind);
        return (
        <section key={kind}>
          <div className="mb-1.5 flex items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
            <span>{title} · este mes</span>
            <span className="font-normal">{rows.length}</span>
            <span className="flex-1" />
            <span className="font-normal normal-case">{formatMoney(rows.filter((c) => !c.archived).reduce((a, c) => a + (used[c.id] ?? 0), 0), meta?.currency)}</span>
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
            {rows.map((c, i) => {
              const u = used[c.id] ?? 0;
              const nudge = async (delta: number) => {
                try {
                  await api.finCategoryMove(c.id, delta);
                  await changed();
                } catch (e) {
                  toast("error", (e as Error).message);
                }
              };
              return (
                <div key={c.id} data-cat-row={c.id} className="flex items-center gap-3 px-3 py-2">
                  {/* El orden es tuyo, así que se edita desde aquí y no solo al crear. */}
                  <span className="flex flex-none flex-col">
                    <button type="button" data-cat-up={c.id} disabled={i === 0} title="Subir"
                      onClick={() => void nudge(-1)} className="text-faint hover:text-text disabled:opacity-25 disabled:hover:text-faint">
                      <ChevronUp size={12} />
                    </button>
                    <button type="button" data-cat-down={c.id} disabled={i === rows.length - 1} title="Bajar"
                      onClick={() => void nudge(1)} className="text-faint hover:text-text disabled:opacity-25 disabled:hover:text-faint">
                      <ChevronDown size={12} />
                    </button>
                  </span>
                  <span className="flex w-48 min-w-0 items-center gap-1.5 text-[13px] font-semibold" style={{ color: c.colour, opacity: c.archived ? 0.5 : 1 }}>
                    <span className="truncate">{c.icon} {c.name}{c.archived ? " (archivada)" : ""}</span>
                    {c.rollover && (
                      <span className="flex-none rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-emerald-400">
                        Rollover
                      </span>
                    )}
                  </span>
                  {c.budget_month_cents ? (
                    <>
                      <ProgressBar value={u} max={c.budget_month_cents} tone={kind === "gasto" ? ratioTone(u / c.budget_month_cents) : undefined} colour={kind === "gasto" ? undefined : c.colour} height={8} label={`Uso ${c.name}`} className="min-w-[80px] flex-1" />
                      <span className="w-10 text-right font-mono text-[11px] text-faint">{Math.round((100 * u) / c.budget_month_cents)}%</span>
                      <span className="font-mono text-[12px]" style={{ color: u > c.budget_month_cents && kind === "gasto" ? "var(--nv-danger)" : "var(--nv-dim)" }}>{formatMoney(u, meta?.currency)} / {formatMoney(c.budget_month_cents, meta?.currency)}</span>
                    </>
                  ) : <span className="font-mono text-[12px] text-dim">{formatMoney(u, meta?.currency)}</span>}
                  <span className="flex-1" />
                  <GhostButton onClick={() => setEditing({ id: c.id, kind: c.kind })} className="py-0.5">Editar</GhostButton>
                </div>
              );
            })}
          </div>
        </section>
      );})}
      <section data-rules-section className="space-y-2.5 pt-2">
        <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
          Reglas de autocategorización
        </div>
        <div className="space-y-2.5 rounded-2xl border border-line bg-card p-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Patrón de regla"
              className={cn(input, "min-w-[140px] flex-1 py-1.5")}
              placeholder="Patrón (ej. uber eats)"
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
            />
            <select
              aria-label="Tipo de regla"
              className={cn(input, "w-auto py-1.5")}
              value={ruleType}
              onChange={(e) => {
                const nextType = e.target.value as "" | "gasto" | "ingreso";
                setRuleType(nextType);
                if (ruleCategory && nextType) {
                  const selCat = (meta?.categories ?? []).find((c) => c.id === ruleCategory);
                  if (!selCat || selCat.kind !== nextType) setRuleCategory("");
                }
              }}
            >
              <option value="">Cualquiera</option>
              <option value="gasto">Gasto</option>
              <option value="ingreso">Ingreso</option>
            </select>
            <select
              aria-label="Categoría de regla"
              className={cn(input, "w-auto max-w-[170px] py-1.5")}
              value={ruleCategory}
              onChange={(e) => setRuleCategory(e.target.value)}
            >
              <option value="">Categoría…</option>
              {availableRuleCats.map((c) => (
                <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
              ))}
            </select>
            {activeAccounts.length > 0 && (
              <select
                aria-label="Cuenta de regla"
                className={cn(input, "w-auto max-w-[150px] py-1.5")}
                value={ruleAccount}
                onChange={(e) => setRuleAccount(e.target.value)}
              >
                <option value="">Cuenta (opcional)</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.icon ? `${a.icon} ` : ""}{a.name}</option>
                ))}
              </select>
            )}
            <input
              aria-label="Etiquetas de regla"
              className={cn(input, "w-36 py-1.5")}
              placeholder="Etiquetas (a, b)"
              value={ruleTags}
              onChange={(e) => setRuleTags(e.target.value)}
            />
            <PrimaryButton onClick={() => void saveRule()} className="py-1.5 text-[12px]">
              Guardar regla
            </PrimaryButton>
          </div>
          {rules.length === 0 ? (
            <p className="text-[12px] text-faint">
              Sin reglas todavía. Las reglas se aplican en Registro rápido, Escáner de facturas e Importación CSV.
            </p>
          ) : (
            <div className="divide-y divide-line border-t border-line pt-1">
              {rules.map((r) => {
                const cat = (meta?.categories ?? []).find((c) => c.id === r.category);
                const acc = r.account_id ? (meta?.accounts ?? []).find((a) => a.id === r.account_id) : undefined;
                return (
                  <div key={r.id} className="flex flex-wrap items-center gap-2 py-1.5 text-[12px]">
                    <span className="rounded bg-elevated px-2 py-0.5 font-mono text-text">«{r.pattern}»</span>
                    <span className="text-faint">→</span>
                    <span className="font-medium text-text">{cat ? `${cat.icon} ${cat.name}` : r.category}</span>
                    {r.type && <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-dim">{r.type}</span>}
                    {acc && <span className="rounded bg-elevated/70 px-1.5 py-0.5 text-[10.5px] text-dim">{acc.icon ? `${acc.icon} ` : ""}{acc.name}</span>}
                    {(r.tags ?? []).map((t) => (
                      <span key={t} className="rounded-full border border-line px-1.5 py-0.5 font-mono text-[10px] text-dim">#{t}</span>
                    ))}
                    <span className="flex-1" />
                    <GhostButton danger onClick={() => void deleteRule(r.id)} className="px-1.5 py-0.5" title="Eliminar regla">
                      <Trash2 size={12} />
                    </GhostButton>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
