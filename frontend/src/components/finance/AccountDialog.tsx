// Create or edit a finance account (cash, bank, credit card, savings, investment, wallet).

import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { FinAccountType } from "../../lib/types";
import { useApp } from "../../store/app";
import { accountOf, useFinance } from "../../store/finance";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { confirmAction } from "../ui";
import { MoneyInput } from "./parts";

export const ACCOUNT_TYPE_LABELS: Record<FinAccountType, string> = {
  efectivo: "Efectivo",
  banco: "Banco",
  tarjeta_credito: "Tarjeta de crédito",
  ahorro: "Ahorro",
  inversion: "Inversión",
  billetera: "Billetera digital",
};

export const ACCOUNT_TYPE_ICONS: Record<FinAccountType, string> = {
  efectivo: "💵",
  banco: "🏦",
  tarjeta_credito: "💳",
  ahorro: "🐷",
  inversion: "📈",
  billetera: "📱",
};

const COLOURS = ["#38bdf8", "#4ade80", "#f97316", "#eab308", "#a78bfa", "#f43f5e", "#14b8a6", "#94a3b8"];

export function AccountDialog() {
  const editingId = useFinance((s) => s.accountEditing);
  const setEditing = useFinance((s) => s.setAccountEditing);
  const meta = useFinance((s) => s.meta);
  const changed = useFinance((s) => s.changed);
  const toast = useApp((s) => s.toast);

  const [name, setName] = useState("");
  const [type, setType] = useState<FinAccountType>("banco");
  const [icon, setIcon] = useState("🏦");
  const [colour, setColour] = useState("#38bdf8");
  const [initialCents, setInitialCents] = useState<number | null>(null);
  const [initialNegative, setInitialNegative] = useState(false);
  const [limitCents, setLimitCents] = useState<number | null>(null);
  const [cutoffDay, setCutoffDay] = useState("");
  const [dueDay, setDueDay] = useState("");
  const [aprPct, setAprPct] = useState("");
  const [minPaymentCents, setMinPaymentCents] = useState<number | null>(null);
  const [includeNetWorth, setIncludeNetWorth] = useState(true);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (editingId === null) return;
    if (!editingId) {
      setName("");
      setType("banco");
      setIcon(ACCOUNT_TYPE_ICONS.banco);
      setColour("#38bdf8");
      setInitialCents(null);
      setInitialNegative(false);
      setLimitCents(null);
      setCutoffDay("");
      setDueDay("");
      setAprPct("");
      setMinPaymentCents(null);
      setIncludeNetWorth(true);
      setNotes("");
      return;
    }
    const acc = accountOf(meta, editingId);
    if (!acc) return;
    setName(acc.name);
    setType(acc.type);
    setIcon(acc.icon || ACCOUNT_TYPE_ICONS[acc.type]);
    setColour(acc.colour || "#38bdf8");
    setInitialCents(Math.abs(acc.initial_balance_cents));
    setInitialNegative(acc.type === "tarjeta_credito" ? acc.initial_balance_cents <= 0 : acc.initial_balance_cents < 0);
    setLimitCents(acc.credit_limit_cents || null);
    setCutoffDay(acc.cutoff_day ? String(acc.cutoff_day) : "");
    setDueDay(acc.due_day ? String(acc.due_day) : "");
    setAprPct(acc.apr_bps ? String(Math.round(acc.apr_bps) / 100) : "");
    setMinPaymentCents(acc.min_payment_cents || null);
    setIncludeNetWorth(acc.include_in_net_worth !== false);
    setNotes(acc.notes || "");
  }, [editingId, meta]);

  if (editingId === null) return null;
  const isCard = type === "tarjeta_credito";
  const close = () => setEditing(null);

  const save = async () => {
    if (!name.trim()) {
      toast("error", "La cuenta necesita un nombre.");
      return;
    }
    const rawInitial = initialCents ?? 0;
    const signedInitial = isCard
      ? (initialNegative || !editingId ? -rawInitial : rawInitial)
      : (initialNegative ? -rawInitial : rawInitial);

    const parsedApr = Number(String(aprPct || "").replace(",", "."));
    const apr_bps =
      isCard && Number.isFinite(parsedApr) && parsedApr > 0
        ? Math.min(50000, Math.round(parsedApr * 100))
        : 0;
    const min_payment_cents = isCard ? Math.max(0, minPaymentCents ?? 0) : 0;

    try {
      await api.finAccountSave(editingId, {
        name: name.trim(),
        type,
        icon: icon.trim() || ACCOUNT_TYPE_ICONS[type],
        colour,
        initial_balance_cents: signedInitial,
        credit_limit_cents: isCard ? (limitCents ?? 0) : 0,
        cutoff_day: isCard ? Math.max(0, Math.min(31, parseInt(cutoffDay || "0", 10) || 0)) : 0,
        due_day: isCard ? Math.max(0, Math.min(31, parseInt(dueDay || "0", 10) || 0)) : 0,
        ...(isCard ? { apr_bps, min_payment_cents } : {}),
        include_in_net_worth: includeNetWorth,
        notes: notes.trim(),
      });
      close();
      await changed();
    } catch (err) {
      toast("error", (err as Error).message);
    }
  };

  const remove = async () => {
    if (!editingId) return;
    const ok = await confirmAction(
      "Eliminar cuenta",
      "Si tiene movimientos asociados se archivará para conservar el historial; si no, irá a la papelera.",
      "Eliminar",
      true,
    );
    if (!ok) return;
    try {
      const res = await api.finAccountDelete(editingId);
      toast("info", res.action === "archived" ? "Cuenta archivada (conserva su historial)." : "Cuenta movida a la papelera.");
      close();
      await changed();
    } catch (err) {
      toast("error", (err as Error).message);
    }
  };

  return (
    <Modal
      title={editingId ? "Editar cuenta" : "Nueva cuenta"}
      onClose={close}
      width={480}
      footer={
        <>
          {editingId && (
            <GhostButton danger onClick={() => void remove()}>
              <Trash2 size={13} /> Eliminar
            </GhostButton>
          )}
          <span className="flex-1" />
          <GhostButton onClick={close}>Cancelar</GhostButton>
          <PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton>
        </>
      }
    >
      <Field label="Nombre">
        <input
          className={input}
          autoFocus
          placeholder="p. ej. Banco Principal, Visa"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>

      <div className="grid grid-cols-[1fr_76px] gap-3">
        <Field label="Tipo">
          <select
            className={input}
            value={type}
            onChange={(e) => {
              const next = e.target.value as FinAccountType;
              setType(next);
              setIcon(ACCOUNT_TYPE_ICONS[next]);
              if (next === "tarjeta_credito") setInitialNegative(true);
            }}
          >
            {(meta?.account_types ?? (Object.keys(ACCOUNT_TYPE_LABELS) as FinAccountType[])).map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_ICONS[t]} {ACCOUNT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Icono">
          <input className={input} value={icon} maxLength={4} onChange={(e) => setIcon(e.target.value)} />
        </Field>
      </div>

      <Field label="Color">
        <div className="flex flex-wrap gap-2">
          {COLOURS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              onClick={() => setColour(c)}
              className="h-6 w-6 rounded-full border-2 transition-transform"
              style={{
                backgroundColor: c,
                borderColor: colour === c ? "#fff" : "transparent",
                transform: colour === c ? "scale(1.1)" : "scale(1)",
              }}
            />
          ))}
        </div>
      </Field>

      <Field label={isCard ? "Deuda inicial" : "Saldo inicial"}>
        <div className="flex items-center gap-2">
          <MoneyInput
            label={isCard ? "Deuda inicial" : "Saldo inicial"}
            value={initialCents}
            onChange={setInitialCents}
            className="flex-1"
          />
          {!isCard && (
            <label className="flex items-center gap-1.5 text-[11.5px] text-dim whitespace-nowrap">
              <input
                type="checkbox"
                checked={initialNegative}
                onChange={(e) => setInitialNegative(e.target.checked)}
              />
              Negativo
            </label>
          )}
        </div>
      </Field>

      {isCard && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Límite de crédito">
              <MoneyInput label="Límite de crédito" value={limitCents} onChange={setLimitCents} className="w-full" />
            </Field>
            <Field label="Día de corte">
              <input
                type="number"
                min={0}
                max={31}
                className={input}
                placeholder="15"
                value={cutoffDay}
                onChange={(e) => setCutoffDay(e.target.value)}
              />
            </Field>
            <Field label="Día de pago">
              <input
                type="number"
                min={0}
                max={31}
                className={input}
                placeholder="5"
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tasa anual (APR %)">
              <input
                type="number"
                step="0.1"
                min={0}
                max={500}
                aria-label="Tasa anual (APR %)"
                className={input}
                placeholder="24"
                value={aprPct}
                onChange={(e) => setAprPct(e.target.value)}
              />
            </Field>
            <Field label="Pago mínimo mensual">
              <MoneyInput
                label="Pago mínimo mensual"
                value={minPaymentCents}
                onChange={setMinPaymentCents}
                className="w-full"
                placeholder="Estimado"
              />
            </Field>
          </div>
        </div>
      )}

      <label className="flex items-center gap-2 text-[12.5px] text-dim">
        <input
          type="checkbox"
          checked={includeNetWorth}
          onChange={(e) => setIncludeNetWorth(e.target.checked)}
        />
        Incluir en el cálculo de patrimonio neto
      </label>

      <Field label="Notas">
        <input
          className={input}
          placeholder="Opcional (ej. últimos 4 dígitos, banco)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
    </Modal>
  );
}
