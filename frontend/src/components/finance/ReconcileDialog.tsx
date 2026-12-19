// Reconcile an account's calculated balance with its real-world balance.

import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinAccountWithBalance } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { MoneyInput } from "./parts";

export function ReconcileDialog({
  account,
  onDone,
}: {
  account: FinAccountWithBalance | null;
  onDone?: () => void;
}) {
  const close = useFinance((s) => s.setReconcilingAccountId);
  const changed = useFinance((s) => s.changed);
  const toast = useApp((s) => s.toast);
  const [actualAbs, setActualAbs] = useState<number | null>(null);
  const [isNegative, setIsNegative] = useState(false);
  const [day, setDay] = useState(todayIso());

  useEffect(() => {
    if (!account) return;
    setActualAbs(Math.abs(account.balance_cents));
    setIsNegative(account.balance_cents < 0);
    setDay(todayIso());
  }, [account]);

  if (!account) return null;

  const isCard = account.type === "tarjeta_credito";
  const signedTarget = (isNegative ? -1 : 1) * (actualAbs ?? 0);
  const delta = signedTarget - account.balance_cents;

  const save = async () => {
    try {
      const res = await api.finAccountReconcile(account.id, signedTarget, day);
      if (res.movement) {
        toast("info", `Cuenta conciliada (ajuste de ${formatMoney(Math.abs(delta), account.currency)}).`);
      } else {
        toast("info", "La cuenta ya coincide con el saldo real.");
      }
      close(null);
      await changed();
      onDone?.();
    } catch (err) {
      toast("error", (err as Error).message);
    }
  };

  return (
    <Modal
      title={`Conciliar ${account.name}`}
      onClose={() => close(null)}
      width={420}
      footer={
        <>
          <span className="flex-1" />
          <GhostButton onClick={() => close(null)}>Cancelar</GhostButton>
          <PrimaryButton onClick={() => void save()}>Conciliar</PrimaryButton>
        </>
      }
    >
      <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[12.5px] flex items-center justify-between">
        <span className="text-dim">Saldo calculado</span>
        <span className="font-mono font-semibold text-text">
          {formatMoney(account.balance_cents, account.currency, true)}
        </span>
      </div>

      <Field label={isCard ? "Saldo real (negativo = deuda)" : "Saldo real actual"}>
        <div className="flex items-center gap-2">
          <MoneyInput
            label="Saldo real"
            value={actualAbs}
            onChange={setActualAbs}
            autoFocus
            className="flex-1"
            onEnter={() => void save()}
          />
          <label className="flex items-center gap-1.5 text-[11.5px] text-dim whitespace-nowrap">
            <input
              type="checkbox"
              checked={isNegative}
              onChange={(e) => setIsNegative(e.target.checked)}
            />
            {isCard ? "Deuda" : "Negativo"}
          </label>
        </div>
      </Field>

      <Field label="Fecha del ajuste">
        <input type="date" className={input} value={day} onChange={(e) => setDay(e.target.value)} />
      </Field>

      <div className="rounded-lg border border-line/70 bg-elevated/40 px-3 py-2 text-[12px] flex items-center justify-between">
        <span className="text-dim">Diferencia</span>
        <span
          className="font-mono font-semibold"
          style={{
            color: delta === 0 ? "var(--nv-dim)" : delta > 0 ? "var(--nv-mint)" : "var(--nv-danger)",
          }}
        >
          {delta === 0 ? "Sin diferencia" : formatMoney(delta, account.currency, true)}
        </span>
      </div>
    </Modal>
  );
}
