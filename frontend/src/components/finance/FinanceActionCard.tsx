// Tarjeta de acción interactiva del Coach Financiero.
//
// Permite registrar gastos, ingresos o ahorros propuestos por el Coach,
// o ajustar el presupuesto mensual, con un solo clic a través de `api.finAdd` y `api.finBudgetSet`.

import { ArrowLeftRight, ArrowUpRight, Check, Loader2, Pencil, PiggyBank, Plus, Repeat, Tag, Target, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";
import type { FinanceAction } from "../../lib/financeCoachActions";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { cn } from "../ui";

const EMPTY_CATEGORIES: any[] = [];

export function FinanceActionCard({
  action,
  onApplied,
}: {
  action: FinanceAction;
  onApplied?: () => void;
}) {
  const toast = useApp((s) => s.toast);
  const categories = useFinance((s) => s.meta?.categories) ?? EMPTY_CATEGORIES;
  const changed = useFinance((s) => s.changed);

  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [discarded, setDiscarded] = useState(false);

  const handleApply = async () => {
    if (applying || applied || discarded) return;
    setApplying(true);

    try {
      if (action.action === "add_movement") {
        const m = action.movement;
        const targetDate = m.date || todayIso();
        const amountCents = Math.round(m.amount * 100);

        // Resolver id de categoría si coincide por nombre
        let catId = m.category || "";
        if (catId) {
          const norm = catId.toLowerCase().trim();
          const found = categories.find(
            (c) => c.name.toLowerCase().trim() === norm || c.id === catId,
          );
          if (found) catId = found.id;
        }

        await api.finAdd(targetDate, {
          type: m.type,
          amount_cents: amountCents,
          what: m.what,
          category: catId,
          reason: "",
          goal: m.goal || undefined,
        });

        await changed();
        setApplied(true);
        toast("info", `${m.type === "gasto" ? "Gasto" : m.type === "ingreso" ? "Ingreso" : "Ahorro"} registrado: ${formatMoney(amountCents)}`);
      } else if (action.action === "set_budget") {
        const budgetCents = Math.round(action.budget * 100);
        await api.finBudgetSet(budgetCents);
        await changed();
        setApplied(true);
        toast("info", `Presupuesto mensual actualizado a ${formatMoney(budgetCents)}`);
      } else if (action.action === "create_category") {
        const c = action.category;
        await api.finCategorySave("", {
          name: c.name,
          kind: c.kind,
          icon: "",
          colour: c.colour || "#4f46e5",
          budget_month_cents: c.budget ? Math.round(c.budget * 100) : 0,
        });
        await changed();
        setApplied(true);
        toast("info", `Categoría «${c.name}» creada en Finanzas`);
      } else if (action.action === "add_saving") {
        const s = action.saving;
        const targetDate = s.date || todayIso();
        const amountCents = Math.round(s.amount * 100);

        let goalId = s.goal_id || "";
        if (!goalId) {
          const res = await api.finGoals();
          const goals = res?.goals ?? [];
          const norm = s.goal_name.toLowerCase().trim();
          const found = goals.find(
            (g) => g.name.toLowerCase().trim() === norm || g.name.toLowerCase().includes(norm) || norm.includes(g.name.toLowerCase()),
          );
          if (found) goalId = found.id;
        }

        if (!goalId) {
          throw new Error(`No se encontró la meta de ahorro «${s.goal_name}».`);
        }

        await api.finAdd(targetDate, {
          type: "ahorro",
          amount_cents: amountCents,
          what: `Ahorro ${s.goal_name}`,
          category: "",
          reason: "",
          goal: goalId,
        });

        await changed();
        setApplied(true);
        toast("info", `Ahorro de ${formatMoney(amountCents)} asignado a «${s.goal_name}»`);
      } else if (action.action === "remove_movement") {
        const m = action.movement;
        const targetDate = m.day || todayIso();
        let targetId = m.movement_id;
        if (!targetId) {
          const dayMovs = await api.finRange(targetDate, targetDate);
          const targetWhat = m.what ? m.what.toLowerCase().trim() : "";
          const found = dayMovs.find((item) => {
            const itemWhat = String(item.what || "").toLowerCase();
            const matchWhat = targetWhat
              ? itemWhat.includes(targetWhat) || targetWhat.includes(itemWhat)
              : true;
            const matchAmount = m.amount ? Math.abs(item.amount_cents - m.amount * 100) < 50 : true;
            return matchWhat && matchAmount;
          });
          targetId = found?.id;
        }

        if (!targetId) {
          throw new Error(`No se encontró el movimiento para eliminar en la fecha ${targetDate}.`);
        }

        await api.finDelete(targetDate, targetId);
        await changed();
        setApplied(true);
        toast("info", "Movimiento eliminado de tu Diario");
      } else if (action.action === "edit_movement") {
        const { target, changes } = action;
        const day = target.day || todayIso();
        // `finUpdate` rewrites the whole movement, so start from the stored one and overlay only the changes.
        const dayMovs = await api.finRange(day, day);
        let current = target.movement_id ? dayMovs.find((item) => item.id === target.movement_id) : undefined;
        if (!current && !target.movement_id) {
          const what = (target.what ?? "").toLowerCase().trim();
          const matches = dayMovs.filter((item) => {
            const itemWhat = String(item.what || "").toLowerCase();
            const okWhat = what ? itemWhat.includes(what) || what.includes(itemWhat) : true;
            const okAmount = target.amount ? Math.abs(item.amount_cents - target.amount * 100) < 50 : true;
            return okWhat && okAmount;
          });
          if (matches.length > 1) {
            throw new Error(`Hay ${matches.length} movimientos que coinciden el ${day}; indica cuál con más detalle.`);
          }
          current = matches[0];
        }
        if (!current?.id) throw new Error(`No se encontró el movimiento a corregir el ${day}.`);
        const hasSplits = Array.isArray(current.splits) && current.splits.length > 0;
        if (hasSplits && (changes.amount !== undefined || changes.category)) {
          throw new Error("Este movimiento está dividido en categorías; edítalo desde el Diario para no desajustar la división.");
        }

        let categoryId = current.category ?? "";
        if (changes.category) {
          if (current.type !== "gasto" && current.type !== "ingreso") {
            throw new Error("Solo los gastos e ingresos tienen categoría.");
          }
          const norm = changes.category.toLowerCase().trim();
          const found = categories.find((c) => c.name.toLowerCase().trim() === norm || c.id === changes.category);
          if (!found) throw new Error(`No se encontró la categoría «${changes.category}».`);
          categoryId = found.id;
        }
        const fields = {
          type: current.type,
          amount_cents: changes.amount !== undefined ? Math.round(changes.amount * 100) : current.amount_cents,
          what: changes.what ?? current.what ?? "",
          reason: current.reason ?? "",
          time: current.time ?? "",
          category: categoryId,
          goal: current.goal ?? "",
          account_id: current.account_id ?? "",
          to_account_id: current.to_account_id ?? "",
          tags: current.tags ?? [],
          attachments: current.attachments ?? [],
          ...(hasSplits ? { splits: current.splits } : {}),
        };
        await api.finUpdate(day, current.id, fields, changes.date && changes.date !== day ? changes.date : "");
        await changed();
        setApplied(true);
        toast("info", "Movimiento corregido");
      } else if (action.action === "transfer") {
        const t = action.transfer;
        const accounts = (await api.finAccounts?.())?.accounts ?? [];
        const find = (name: string) => {
          const n = name.toLowerCase().trim();
          return accounts.find((a) => a.name.toLowerCase().trim() === n)
            ?? accounts.find((a) => a.name.toLowerCase().includes(n) || n.includes(a.name.toLowerCase()));
        };
        const from = find(t.from);
        const to = find(t.to);
        if (!from) throw new Error(`No se encontró la cuenta «${t.from}».`);
        if (!to) throw new Error(`No se encontró la cuenta «${t.to}».`);
        if (from.id === to.id) throw new Error("La cuenta de origen y la de destino son la misma.");
        const amountCents = Math.round(t.amount * 100);
        await api.finAdd(t.date || todayIso(), {
          type: "transferencia",
          amount_cents: amountCents,
          what: t.what || `Transferencia ${from.name} a ${to.name}`,
          category: "",
          reason: "",
          account_id: from.id,
          to_account_id: to.id,
        });
        await changed();
        setApplied(true);
        toast("info", `Transferencia de ${formatMoney(amountCents)} de ${from.name} a ${to.name}`);
      } else if (action.action === "set_category_budget") {
        const b = action.category_budget;
        const n = b.category.toLowerCase().trim();
        const cat = categories.find((c) => c.id === b.category || c.name.toLowerCase().trim() === n)
          ?? categories.find((c) => c.name.toLowerCase().includes(n) || n.includes(c.name.toLowerCase()));
        if (!cat) throw new Error(`No se encontró la categoría «${b.category}».`);
        const cents = Math.round(b.budget * 100);
        await api.finCategorySave(cat.id, { ...cat, budget_month_cents: cents });
        await changed();
        setApplied(true);
        toast("info", `Tope de «${cat.name}» ajustado a ${formatMoney(cents)}`);
      } else if (action.action === "create_goal") {
        const g = action.goal;
        const cents = Math.round(g.target * 100);
        await api.finGoalSave("", {
          name: g.name,
          icon: "",
          target_cents: cents,
          suggested_cents: 0,
          start: todayIso(),
          deadline: g.deadline || "",
          colour: g.colour || "#38bdf8",
          show_in_daily: true,
          cadence: { mode: "rule", rule: "daily" },
          status: "Activa",
          notes: "",
        });
        await changed();
        setApplied(true);
        toast("info", `Meta «${g.name}» creada por ${formatMoney(cents)}`);
      } else if (action.action === "create_recurring") {
        const r = action.recurring;
        const amountCents = Math.round(r.amount * 100);
        let catId = r.category || "";
        if (catId) {
          const norm = catId.toLowerCase().trim();
          const found = categories.find((c) => c.name.toLowerCase().trim() === norm || c.id === catId);
          if (found) catId = found.id;
        }
        const freqMap: Record<string, string> = {
          diaria: "daily",
          semanal: "weekly",
          mensual: "monthly",
          anual: "yearly",
        };
        const rule = freqMap[r.frequency || "mensual"] || "monthly";
        await api.finRecurringSave("", {
          type: r.type || "gasto",
          amount_cents: amountCents,
          what: r.what,
          category: catId,
          rule,
          start: todayIso(),
        });
        await changed();
        setApplied(true);
        toast("info", `Recurrente «${r.what}» programado (${formatMoney(amountCents)}/${r.frequency || "mes"})`);
      }
      onApplied?.();
    } catch (e) {
      toast("error", `Error al ejecutar acción: ${(e as Error).message}`);
    } finally {
      setApplying(false);
    }
  };

  if (discarded) {
    return (
      <div className="mt-2.5 rounded-lg border border-line bg-surface/40 p-2 text-[11px] text-faint">
        Acción financiera descartada.
      </div>
    );
  }

  if (action.action === "remove_movement") {
    const m = action.movement;
    const amountCents = m.amount ? Math.round(m.amount * 100) : null;
    return (
      <div className="mt-2.5 rounded-lg border border-danger/30 bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between border-b border-line/60 pb-2">
          <div className="flex items-center gap-1.5 text-danger">
            <Trash2 size={14} />
            <span className="text-[12px] font-semibold">
              Eliminar Movimiento del Diario
            </span>
          </div>
          {applied && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-mint">
              <Check size={12} /> Movimiento eliminado
            </span>
          )}
        </div>

        <div className="my-2.5 rounded bg-panel/70 p-2.5 text-[12px]">
          <p className="text-text">
            ¿Deseas eliminar este registro de tu Diario?
          </p>
          <div className="mt-1.5 flex items-center justify-between font-medium">
            <span className="text-text">{m.what || "Movimiento"}</span>
            {amountCents !== null && (
              <span className="font-mono font-bold text-danger">{formatMoney(amountCents)}</span>
            )}
          </div>
          <div className="text-[10.5px] text-faint">
            Fecha: {m.day || "Hoy"}
          </div>
        </div>

        {!applied && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDiscarded(true)}
              disabled={applying}
              className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] text-faint hover:bg-hover hover:text-text disabled:opacity-50 transition-colors"
            >
              Conservar
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={applying}
              className={cn(
                "flex items-center gap-1 rounded bg-danger px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-danger/80 disabled:opacity-60 transition-colors",
              )}
            >
              {applying ? (
                <>
                  <Loader2 size={12} className="animate-spin" /> Eliminando…
                </>
              ) : (
                <>
                  <Trash2 size={12} /> Eliminar de mi Diario
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (action.action === "create_recurring") {
    const r = action.recurring;
    const amountCents = Math.round(r.amount * 100);
    return (
      <div className="mt-2.5 rounded-lg border border-accent/40 bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between border-b border-line/60 pb-2">
          <div className="flex items-center gap-1.5 text-accent-text">
            <Repeat size={14} />
            <span className="text-[12px] font-semibold text-text">
              Programar Recurrente ({r.frequency || "mensual"})
            </span>
          </div>
          {applied && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-mint">
              <Check size={12} /> Recurrente programado
            </span>
          )}
        </div>

        <div className="my-2.5 rounded bg-panel/70 p-2.5 text-[12px] space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-text">{r.what}</span>
            <span className="font-mono font-bold text-text">{formatMoney(amountCents)}</span>
          </div>
          <div className="flex items-center gap-2 text-[10.5px] text-faint">
            <span className="capitalize">{r.type || "gasto"} {r.frequency || "mensual"}</span>
            {r.category && <span>· Categoría: {r.category}</span>}
          </div>
        </div>

        {!applied && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDiscarded(true)}
              disabled={applying}
              className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] text-faint hover:bg-hover hover:text-text disabled:opacity-50 transition-colors"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={applying}
              className={cn(
                "flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-accent-strong disabled:opacity-60 transition-colors",
              )}
            >
              {applying ? (
                <>
                  <Loader2 size={12} className="animate-spin" /> Programando…
                </>
              ) : (
                <>
                  <Plus size={12} /> Programar {formatMoney(amountCents)}/{r.frequency || "mes"}
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (action.action === "add_saving") {
    const s = action.saving;
    const amountCents = Math.round(s.amount * 100);
    return (
      <div className="mt-2.5 rounded-lg border border-accent/40 bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between border-b border-line/60 pb-2">
          <div className="flex items-center gap-1.5 text-accent-text">
            <PiggyBank size={14} />
            <span className="text-[12px] font-semibold text-text">
              Aporte a Meta de Ahorro
            </span>
          </div>
          {applied && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-mint">
              <Check size={12} /> Ahorro registrado
            </span>
          )}
        </div>

        <div className="my-2.5 rounded bg-panel/70 p-2.5 text-[12px] space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-text">{s.goal_name}</span>
            <span className="font-mono font-bold text-accent-text">{formatMoney(amountCents)}</span>
          </div>
          <div className="text-[10.5px] text-faint">
            Fecha de aporte: {s.date || "Hoy"}
          </div>
        </div>

        {!applied && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDiscarded(true)}
              disabled={applying}
              className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] text-faint hover:bg-hover hover:text-text disabled:opacity-50 transition-colors"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={applying}
              className={cn(
                "flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-accent-strong disabled:opacity-60 transition-colors",
              )}
            >
              {applying ? (
                <>
                  <Loader2 size={12} className="animate-spin" /> Guardando…
                </>
              ) : (
                <>
                  <Plus size={12} /> Aportar {formatMoney(amountCents)} a «{s.goal_name}»
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (action.action === "edit_movement" || action.action === "transfer" || action.action === "set_category_budget" || action.action === "create_goal") {
    let title = "";
    let lines: Array<[string, string]> = [];
    let doneLabel = "";
    let Icon = ArrowUpRight;
    if (action.action === "edit_movement") {
      const { target, changes } = action;
      title = "Corregir movimiento";
      doneLabel = "Movimiento corregido";
      Icon = Pencil;
      lines = [
        ["Movimiento", [target.what, target.amount ? formatMoney(Math.round(target.amount * 100)) : "", target.day || "Hoy"].filter(Boolean).join(" · ")],
        ...(changes.what ? [["Nueva descripción", changes.what] as [string, string]] : []),
        ...(changes.amount !== undefined ? [["Nuevo importe", formatMoney(Math.round(changes.amount * 100))] as [string, string]] : []),
        ...(changes.category ? [["Nueva categoría", changes.category] as [string, string]] : []),
        ...(changes.date ? [["Nueva fecha", changes.date] as [string, string]] : []),
      ];
    } else if (action.action === "transfer") {
      const t = action.transfer;
      title = "Transferencia entre cuentas";
      doneLabel = "Transferencia registrada";
      Icon = ArrowLeftRight;
      lines = [["Desde", t.from], ["Hacia", t.to], ["Importe", formatMoney(Math.round(t.amount * 100))], ["Fecha", t.date || "Hoy"]];
    } else if (action.action === "set_category_budget") {
      const b = action.category_budget;
      title = "Ajustar tope de categoría";
      doneLabel = "Tope actualizado";
      Icon = Tag;
      lines = [["Categoría", b.category], ["Nuevo tope mensual", formatMoney(Math.round(b.budget * 100))]];
    } else {
      const g = action.goal;
      title = "Nueva meta de ahorro";
      doneLabel = "Meta creada";
      Icon = Target;
      lines = [["Meta", g.name], ["Objetivo", formatMoney(Math.round(g.target * 100))], ["Fecha límite", g.deadline || "Sin fecha"]];
    }
    return (
      <div className="mt-2.5 rounded-lg border border-accent/40 bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between border-b border-line/60 pb-2">
          <div className="flex items-center gap-1.5 text-accent-text">
            <Icon size={14} />
            <span className="text-[12px] font-semibold text-text">{title}</span>
          </div>
          {applied && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-mint">
              <Check size={12} /> {doneLabel}
            </span>
          )}
        </div>
        <div className="my-2.5 space-y-1 rounded bg-panel/70 p-2.5 text-[12px]">
          {lines.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3">
              <span className="text-faint">{k}</span>
              <span className="font-medium text-text">{v}</span>
            </div>
          ))}
        </div>
        {!applied && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={() => setDiscarded(true)} disabled={applying}
              className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] text-faint transition-colors hover:bg-hover hover:text-text disabled:opacity-50">
              Descartar
            </button>
            <button type="button" onClick={() => void handleApply()} disabled={applying}
              className="flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-[11.5px] font-medium text-white transition-colors hover:bg-accent/80 disabled:opacity-60">
              {applying ? (<><Loader2 size={12} className="animate-spin" /> Aplicando…</>) : (<><Check size={12} /> Aplicar</>)}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (action.action === "create_category") {
    const c = action.category;
    return (
      <div className="mt-2.5 rounded-lg border border-accent/40 bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between border-b border-line/60 pb-2">
          <div className="flex items-center gap-1.5 text-accent-text">
            <Tag size={14} />
            <span className="text-[12px] font-semibold text-text">
              Nueva Categoría de {c.kind === "ingreso" ? "Ingreso" : "Gasto"}
            </span>
          </div>
          {applied && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-mint">
              <Check size={12} /> Categoría creada
            </span>
          )}
        </div>

        <div className="my-2.5 rounded bg-panel/70 p-2.5 text-[12px]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-text">{c.name}</span>
            <span className="rounded bg-hover px-1.5 py-0.5 text-[10px] text-dim capitalize">
              {c.kind}
            </span>
            {c.budget ? (
              <span className="text-[11px] text-dim">
                · Presupuesto: {formatMoney(Math.round(c.budget * 100))}
              </span>
            ) : null}
          </div>
        </div>

        {!applied && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDiscarded(true)}
              disabled={applying}
              className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] text-faint hover:bg-hover hover:text-text disabled:opacity-50 transition-colors"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={applying}
              className={cn(
                "flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-accent-strong disabled:opacity-60 transition-colors",
              )}
            >
              {applying ? (
                <>
                  <Loader2 size={12} className="animate-spin" /> Creando…
                </>
              ) : (
                <>
                  <Plus size={12} /> Crear categoría «{c.name}»
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (action.action === "set_budget") {
    const budgetCents = Math.round(action.budget * 100);
    return (
      <div className="mt-2.5 rounded-lg border border-accent/40 bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between border-b border-line/60 pb-2">
          <div className="flex items-center gap-1.5 text-accent-text">
            <Target size={14} />
            <span className="text-[12px] font-semibold text-text">
              Ajuste de Presupuesto Mensual
            </span>
          </div>
          {applied && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-mint">
              <Check size={12} /> Presupuesto guardado
            </span>
          )}
        </div>

        <div className="my-2.5 rounded bg-panel/70 p-2.5 text-[12px]">
          <p className="text-text">
            ¿Deseas fijar el presupuesto total del mes en{" "}
            <strong className="font-bold text-accent-text">{formatMoney(budgetCents)}</strong>?
          </p>
        </div>

        {!applied && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDiscarded(true)}
              disabled={applying}
              className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] text-faint hover:bg-hover hover:text-text disabled:opacity-50 transition-colors"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={applying}
              className={cn(
                "flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-accent-strong disabled:opacity-60 transition-colors",
              )}
            >
              {applying ? (
                <>
                  <Loader2 size={12} className="animate-spin" /> Guardando…
                </>
              ) : (
                <>
                  <Plus size={12} /> Establecer presupuesto de {formatMoney(budgetCents)}
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  const m = action.movement;
  const amountCents = Math.round(m.amount * 100);
  const isGasto = m.type === "gasto";
  const isIngreso = m.type === "ingreso";
  const isRetiro = m.type === "retiro";

  return (
    <div className="mt-2.5 rounded-lg border border-line-strong bg-surface p-3 shadow-sm">
      <div className="flex items-center justify-between border-b border-line/60 pb-2">
        <div className="flex items-center gap-1.5">
          {isGasto ? (
            <TrendingDown size={14} className="text-danger" />
          ) : isIngreso ? (
            <TrendingUp size={14} className="text-mint" />
          ) : isRetiro ? (
            <ArrowUpRight size={14} className="text-amber-500" />
          ) : (
            <PiggyBank size={14} className="text-accent-text" />
          )}
          <span className="text-[12px] font-semibold text-text capitalize">
            {m.type}: {formatMoney(amountCents)}
          </span>
        </div>
        {applied && (
          <span className="flex items-center gap-1 text-[11px] font-medium text-mint">
            <Check size={12} /> Registrado en tu Diario
          </span>
        )}
      </div>

      <div className="my-2.5 rounded bg-panel/70 p-2.5 text-[12px] space-y-1">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-text">{m.what}</span>
          <span className="font-mono font-bold text-text">{formatMoney(amountCents)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-faint">
          {m.category && (
            <span className="inline-flex items-center gap-1 rounded bg-hover px-1.5 py-0.5 text-dim">
              <Tag size={10} /> {m.category}
            </span>
          )}
          <span>Fecha: {m.date || "Hoy"}</span>
        </div>
      </div>

      {!applied && (
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setDiscarded(true)}
            disabled={applying}
            className="flex items-center gap-1 rounded px-2.5 py-1 text-[11px] text-faint hover:bg-hover hover:text-text disabled:opacity-50 transition-colors"
          >
            Descartar
          </button>
          <button
            type="button"
            onClick={() => void handleApply()}
            disabled={applying}
            className={cn(
              "flex items-center gap-1 rounded px-2.5 py-1 text-[11.5px] font-medium text-white disabled:opacity-60 transition-colors",
              isGasto
                ? "bg-danger hover:bg-danger/80"
                : isIngreso
                  ? "bg-mint hover:bg-mint/80 text-black font-semibold"
                  : isRetiro
                    ? "bg-amber-600 hover:bg-amber-700 text-white font-medium"
                    : "bg-accent hover:bg-accent-strong",
            )}
          >
            {applying ? (
              <>
                <Loader2 size={12} className="animate-spin" /> Registrando…
              </>
            ) : (
              <>
                <Plus size={12} /> Registrar {m.type} de {formatMoney(amountCents)}
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
