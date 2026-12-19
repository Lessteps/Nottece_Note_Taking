// Create or edit a movement: type, amount, day, time, what, category or goal, invoices.

import { AlertCircle, AlertTriangle, CheckCircle2, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import type { Movement, MovementSplit, MovementType } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { Attachments } from "../common/Attachments";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { cn, confirmAction } from "../ui";
import { MoneyInput, TYPE_COLOURS, TYPE_LABELS } from "./parts";

export function MovementDialog() {
  const e = useFinance((s) => s.editing);
  const close = useFinance((s) => s.edit);
  const meta = useFinance((s) => s.meta);
  const lastAccountId = useFinance((s) => s.lastAccountId);
  const setLastAccountId = useFinance((s) => s.setLastAccountId);
  const changed = useFinance((s) => s.changed);
  const toast = useApp((s) => s.toast);
  const [kind, setKind] = useState<MovementType>("gasto");
  const [amount, setAmount] = useState<number | null>(null);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [what, setWhat] = useState("");
  const [category, setCategory] = useState("");
  const [goal, setGoal] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [splitMode, setSplitMode] = useState(false);
  const [splits, setSplits] = useState<Array<{ category: string; amount_cents: number | null; note: string }>>([]);
  const [reason, setReason] = useState("");
  const [refs, setRefs] = useState<string[]>([]);
  const [id, setId] = useState("");
  const [catBudgetInfo, setCatBudgetInfo] = useState<{ used: number; budget: number; name: string; icon: string } | null>(null);

  useEffect(() => {
    if (!e) return;
    const base: Partial<Movement> = e.movement ?? e.preset ?? {};
    const nextKind = (base.type as MovementType) ?? e.kind;
    setKind(nextKind);
    setAmount(base.amount_cents ?? null);
    setDay(e.movement?.date ?? e.day);
    setTime(base.time ?? "");
    setWhat(base.what ?? "");
    setCategory(base.category ?? "");
    setGoal(base.goal ?? "");
    const activeAccounts = (meta?.accounts ?? []).filter((a) => !a.archived);
    const defaultAcc = activeAccounts.some((a) => a.id === lastAccountId) ? lastAccountId : "";
    setAccountId(base.account_id ?? (e.movement ? "" : defaultAcc));
    setToAccountId(base.to_account_id ?? "");
    setTags(base.tags ? [...base.tags] : []);
    setTagDraft("");
    if (base.splits && base.splits.length > 0) {
      setSplitMode(true);
      setSplits(base.splits.map((s) => ({ category: s.category, amount_cents: s.amount_cents, note: s.note ?? "" })));
    } else {
      setSplitMode(false);
      setSplits([]);
    }
    setReason(base.reason ?? "");
    setRefs(base.attachments ?? []);
    if (e.movement) setId(e.movement.id);
    else api.finNewId().then((r) => setId(r.id)).catch(() => setId(""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e]);

  // Consulta en segundo plano el presupuesto mensual de la categoría seleccionada
  useEffect(() => {
    if (kind !== "gasto" || !category || !day) {
      setCatBudgetInfo(null);
      return;
    }
    const d = new Date(`${day}T12:00:00`);
    if (isNaN(d.getTime())) return;
    api.finMonthExtras(d.getFullYear(), d.getMonth() + 1)
      .then((res) => {
        const found = res.budgets.find((b) => b.category.id === category);
        if (found && found.budget > 0) {
          setCatBudgetInfo({
            used: found.used,
            budget: found.budget,
            name: found.category.name,
            icon: found.category.icon,
          });
        } else {
          setCatBudgetInfo(null);
        }
      })
      .catch(() => setCatBudgetInfo(null));
  }, [category, kind, day]);

  if (!e) return null;
  const cancel = () => {
    e.onCancel?.();
    close(null);
  };
  const cats = (meta?.categories ?? []).filter((c) => c.kind === (kind === "ingreso" ? "ingreso" : "gasto") && (!c.archived || c.id === category));
  const accounts = (meta?.accounts ?? []).filter((a) => !a.archived || a.id === accountId || a.id === toAccountId);
  const isTransfer = kind === "transferencia";
  const canSplit = kind === "gasto" || kind === "ingreso";
  const splitSum = splits.reduce((acc, s) => acc + (s.amount_cents ?? 0), 0);
  const splitRemaining = (amount ?? 0) - splitSum;

  const commitTagDraft = (raw: string) => {
    const parts = raw.split(",").map((s) => s.trim().replace(/^#+/, "").trim().toLowerCase()).filter(Boolean);
    if (!parts.length) return;
    setTags((prev) => {
      const seen = new Set(prev);
      const next = [...prev];
      for (const p of parts) {
        if (!seen.has(p) && next.length < 20) {
          seen.add(p);
          next.push(p.slice(0, 40));
        }
      }
      return next;
    });
    setTagDraft("");
  };

  const toggleSplitMode = () => {
    if (!splitMode) {
      setSplits([
        { category, amount_cents: amount ?? null, note: "" },
        { category: "", amount_cents: null, note: "" },
      ]);
      setSplitMode(true);
    } else {
      setSplitMode(false);
      setSplits([]);
    }
  };

  const save = async () => {
    if (!amount) {
      toast("error", "Escribe un importe: 12.500, 12500 o 12,5k");
      return;
    }
    if (isTransfer) {
      if (!accountId || !toAccountId) {
        toast("error", "Selecciona la cuenta de origen y la cuenta de destino.");
        return;
      }
      if (accountId === toAccountId) {
        toast("error", "La cuenta de origen y destino no pueden ser la misma.");
        return;
      }
    }
    let cleanSplits: MovementSplit[] | undefined;
    if (canSplit && splitMode) {
      cleanSplits = splits
        .filter((s) => (s.amount_cents ?? 0) > 0)
        .map((s) => ({
          category: s.category,
          amount_cents: s.amount_cents!,
          ...(s.note.trim() ? { note: s.note.trim() } : {}),
        }));
      const sum = cleanSplits.reduce((acc, s) => acc + s.amount_cents, 0);
      if (!cleanSplits.length || sum !== amount) {
        toast("error", "La suma de las divisiones debe coincidir con el monto total.");
        return;
      }
    }
    const finalTags = tagDraft.trim()
      ? Array.from(new Set([...tags, ...tagDraft.split(",").map((s) => s.trim().replace(/^#+/, "").trim().toLowerCase()).filter(Boolean)]))
      : tags;

    const fields: Partial<Movement> = {
      type: kind,
      amount_cents: amount,
      time,
      what,
      reason,
      attachments: refs,
      account_id: accountId || "",
      to_account_id: isTransfer ? toAccountId : "",
      category: canSplit && !splitMode ? category : "",
      goal: kind === "ahorro" || kind === "retiro" ? goal : "",
      tags: finalTags,
      ...(canSplit && splitMode && cleanSplits ? { splits: cleanSplits } : {}),
    };
    try {
      if (e.movement) await api.finUpdate(e.movement.date, e.movement.id, fields, day);
      else await api.finAdd(day, { ...fields, id });
      if (accountId && !isTransfer) setLastAccountId(accountId);
      e.onSaved?.();
      close(null);
      await changed();
    } catch (err) {
      toast("error", (err as Error).message);
    }
  };

  return (
    <Modal title={e.movement ? "Editar movimiento" : `Nuevo ${TYPE_LABELS[kind].toLowerCase()}`} onClose={cancel} width={520}
      footer={<>
        {e.movement && <GhostButton danger onClick={async () => {
          if (!(await confirmAction("Eliminar movimiento", "Sus facturas van a la papelera de la vault.", "Eliminar", true))) return;
          try {
            await api.finDelete(e.movement!.date, e.movement!.id);
            close(null);
            await changed();
          } catch (err) {
            toast("error", (err as Error).message);
          }
        }}><Trash2 size={13} /> Eliminar</GhostButton>}
        <span className="flex-1" /><GhostButton onClick={cancel}>Cancelar</GhostButton>
        <PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton></>}>
      <div className="flex flex-wrap gap-1.5">
        {(meta?.types ?? ["gasto", "ingreso", "ahorro", "retiro", "transferencia"]).map((t) => (
          <button key={t} type="button" onClick={() => setKind(t)}
            className={cn("flex-1 rounded-lg border px-2 py-1.5 text-[12px] whitespace-nowrap", kind === t ? "text-text" : "border-line text-dim hover:bg-hover")}
            style={kind === t ? { borderColor: TYPE_COLOURS[t], background: `color-mix(in srgb, ${TYPE_COLOURS[t]} 15%, transparent)` } : undefined}>
            {TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <Field label="Importe"><MoneyInput value={amount} onChange={setAmount} autoFocus className="w-full text-[18px]" onEnter={() => void save()} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fecha"><input type="date" className={input} value={day} onChange={(ev) => setDay(ev.target.value)} /></Field>
        <Field label="Hora"><input type="time" className={input} value={time} onChange={(ev) => setTime(ev.target.value)} /></Field>
      </div>
      <Field label="Detalle"><input className={input} value={what} placeholder="p. ej. Almuerzo" onChange={(ev) => setWhat(ev.target.value)} /></Field>
      {isTransfer ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cuenta origen">
            <select aria-label="Cuenta origen" className={input} value={accountId} onChange={(ev) => setAccountId(ev.target.value)}>
              <option value="">Selecciona…</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.icon ? `${a.icon} ` : ""}{a.name}</option>)}
            </select>
          </Field>
          <Field label="Cuenta destino">
            <select aria-label="Cuenta destino" className={input} value={toAccountId} onChange={(ev) => setToAccountId(ev.target.value)}>
              <option value="">Selecciona…</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.icon ? `${a.icon} ` : ""}{a.name}</option>)}
            </select>
          </Field>
        </div>
      ) : accounts.length > 0 && (
        <Field label="Cuenta">
          <select aria-label="Cuenta" className={input} value={accountId} onChange={(ev) => setAccountId(ev.target.value)}>
            <option value="">Sin cuenta</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.icon ? `${a.icon} ` : ""}{a.name}</option>)}
          </select>
        </Field>
      )}
      {canSplit ? (
        <div className="space-y-2">
          {!splitMode ? (
            <Field label="Categoría">
              <div className="flex items-center gap-2">
                <select className={cn(input, "flex-1")} value={category} onChange={(ev) => setCategory(ev.target.value)}>
                  <option value="">Sin categoría</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                </select>
                <GhostButton onClick={toggleSplitMode}>Dividir</GhostButton>
              </div>
              {(() => {
                if (kind !== "gasto" || !catBudgetInfo) return null;
                const draftCents = amount ?? 0;
                const originalAmt = (e.movement && e.movement.category === category) ? e.movement.amount_cents : 0;
                const totalProjected = catBudgetInfo.used - originalAmt + draftCents;
                const limit = catBudgetInfo.budget;
                const pct = limit > 0 ? totalProjected / limit : 0;
                const diff = limit - totalProjected;
                const isOver = totalProjected > limit;
                const isWarning = pct >= 0.8 && !isOver;

                if (isOver) {
                  return (
                    <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-red-500/10 border border-red-500/30 px-2.5 py-1 text-[11px] text-red-400">
                      <AlertTriangle size={12} className="flex-none" />
                      <span>Supera el presupuesto de esta categoría por <b>{formatMoney(Math.abs(diff))}</b> ({formatMoney(totalProjected)} de {formatMoney(limit)})</span>
                    </div>
                  );
                }
                if (isWarning) {
                  return (
                    <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 text-[11px] text-amber-400">
                      <AlertCircle size={12} className="flex-none" />
                      <span>Cerca del límite ({Math.round(pct * 100)}%): {formatMoney(totalProjected)} de {formatMoney(limit)} · Quedan <b>{formatMoney(diff)}</b></span>
                    </div>
                  );
                }
                return (
                  <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-emerald-500/5 border border-emerald-500/20 px-2.5 py-1 text-[11px] text-emerald-400">
                    <CheckCircle2 size={12} className="flex-none" />
                    <span>Dentro del presupuesto ({Math.round(pct * 100)}%): {formatMoney(totalProjected)} de {formatMoney(limit)} · Quedan <b>{formatMoney(diff)}</b></span>
                  </div>
                );
              })()}
            </Field>
          ) : (
            <div className="space-y-2 rounded-lg border border-line bg-surface/60 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Dividir en categorías</span>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className={cn("font-mono", splitRemaining === 0 ? "text-emerald-400" : "text-amber-400")}>
                    {splitRemaining === 0 ? "✓ Cuadrado" : `Restante: ${formatMoney(splitRemaining, meta?.currency, true)}`}
                  </span>
                  <button type="button" onClick={toggleSplitMode} className="text-faint hover:text-text">Cancelar</button>
                </div>
              </div>
              {splits.map((s, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_110px_1fr_28px] gap-1.5 items-center">
                  <select
                    aria-label={`Categoría parte ${idx + 1}`}
                    className={cn(input, "py-1 text-[12px]")}
                    value={s.category}
                    onChange={(ev) => setSplits((prev) => prev.map((x, i) => i === idx ? { ...x, category: ev.target.value } : x))}
                  >
                    <option value="">Sin cat.</option>
                    {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                  </select>
                  <MoneyInput
                    label={`Importe parte ${idx + 1}`}
                    value={s.amount_cents}
                    onChange={(val) => setSplits((prev) => prev.map((x, i) => i === idx ? { ...x, amount_cents: val } : x))}
                    className="py-1 text-[12px]"
                  />
                  <input
                    className={cn(input, "py-1 text-[12px]")}
                    placeholder="Nota"
                    value={s.note}
                    onChange={(ev) => setSplits((prev) => prev.map((x, i) => i === idx ? { ...x, note: ev.target.value } : x))}
                  />
                  <button
                    type="button"
                    aria-label="Quitar parte"
                    onClick={() => setSplits((prev) => prev.filter((_, i) => i !== idx))}
                    className="grid h-7 w-7 place-items-center rounded text-faint hover:bg-hover hover:text-danger"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
              <GhostButton
                onClick={() => setSplits((prev) => [...prev, { category: "", amount_cents: splitRemaining > 0 ? splitRemaining : null, note: "" }])}
              >
                <Plus size={12} /> Añadir parte
              </GhostButton>
            </div>
          )}
        </div>
      ) : !isTransfer ? (
        <Field label="Meta">
          <select className={input} value={goal} onChange={(ev) => setGoal(ev.target.value)}>
            <option value="">Ahorro general</option>
            {(meta?.goals ?? []).map((g) => <option key={g.id} value={g.id}>{g.icon} {g.name}</option>)}
          </select>
        </Field>
      ) : null}
      <Field label="Etiquetas">
        <div className="space-y-1.5">
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 rounded-full border border-line bg-elevated px-2 py-0.5 font-mono text-[11px] text-dim">
                  #{tag}
                  <button type="button" aria-label={`Quitar etiqueta ${tag}`} onClick={() => setTags((prev) => prev.filter((t) => t !== tag))} className="hover:text-text">
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <input
            className={input}
            list="nv-fin-tags"
            placeholder="Añadir etiqueta (Enter o coma)"
            value={tagDraft}
            onChange={(ev) => setTagDraft(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" || ev.key === ",") {
                ev.preventDefault();
                commitTagDraft(tagDraft);
              }
            }}
            onBlur={() => commitTagDraft(tagDraft)}
          />
          <datalist id="nv-fin-tags">
            {(meta?.tags ?? []).map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>
      </Field>
      {reason && <p className="text-[11.5px] text-faint">Nota guardada: {reason}</p>}
      <div>
        <span className="mb-1 block font-mono text-[10.5px] uppercase tracking-wider text-faint">Facturas</span>
        {id ? <Attachments module="finanzas" owner={id} refs={refs} onChange={setRefs} /> : <span className="text-[12px] text-faint">…</span>}
      </div>
    </Modal>
  );
}
