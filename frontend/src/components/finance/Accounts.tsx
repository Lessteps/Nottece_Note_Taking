// Accounts view: assets, liabilities, net worth, credit card utilization, transfers, and reconciliation.

import { ArrowLeftRight, ChevronDown, ChevronRight, Pencil, Plus, Scale } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinAccountsSummary, FinAccountType, FinAccountWithBalance, Movement } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { GhostButton, PrimaryButton } from "../common/forms";
import { StatTile } from "../common/StatTile";
import { ACCOUNT_TYPE_ICONS, ACCOUNT_TYPE_LABELS } from "./AccountDialog";
import { ReconcileDialog } from "./ReconcileDialog";
import { MovementTable } from "./parts";

const GROUP_ORDER: FinAccountType[] = [
  "banco",
  "efectivo",
  "billetera",
  "ahorro",
  "inversion",
  "tarjeta_credito",
];

export function Accounts() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const edit = useFinance((s) => s.edit);
  const setView = useFinance((s) => s.setView);
  const setAccountEditing = useFinance((s) => s.setAccountEditing);
  const reconcilingId = useFinance((s) => s.reconcilingAccountId);
  const setReconcilingId = useFinance((s) => s.setReconcilingAccountId);
  const toast = useApp((s) => s.toast);

  const [accounts, setAccounts] = useState<FinAccountWithBalance[]>([]);
  const [summary, setSummary] = useState<FinAccountsSummary>({
    assets_cents: 0,
    liabilities_cents: 0,
    net_worth_cents: 0,
    account_count: 0,
  });
  const [showArchived, setShowArchived] = useState(false);
  const [openMovId, setOpenMovId] = useState<string | null>(null);
  const [accMovs, setAccMovs] = useState<Movement[]>([]);

  const reload = () => {
    api.finAccounts(true)
      .then((res) => {
        setAccounts(res.accounts);
        setSummary(res.summary);
      })
      .catch((e) => toast("error", (e as Error).message));
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  useEffect(() => {
    if (!openMovId) {
      setAccMovs([]);
      return;
    }
    api.finAccountMovements(openMovId, 50)
      .then(setAccMovs)
      .catch(() => setAccMovs([]));
  }, [openMovId, version]);

  const curr = meta?.currency;
  const archivedCount = accounts.filter((a) => a.archived).length;
  const visible = accounts.filter((a) => showArchived || !a.archived);
  const reconcilingAccount = accounts.find((a) => a.id === reconcilingId) ?? null;

  const grouped = GROUP_ORDER.map((type) => ({
    type,
    items: visible.filter((a) => a.type === type),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[21px] font-semibold text-text">Cuentas</h1>
        <span className="flex-1" />
        {archivedCount > 0 && (
          <GhostButton onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? "Ocultar archivadas" : `Ver archivadas (${archivedCount})`}
          </GhostButton>
        )}
        {accounts.length > 0 && (
          <GhostButton onClick={() => setView("proyeccion")}>Ver proyección →</GhostButton>
        )}
        {visible.length >= 2 && (
          <GhostButton
            onClick={() =>
              edit({
                day: todayIso(),
                kind: "transferencia",
                preset: { type: "transferencia", account_id: visible[0]?.id, to_account_id: visible[1]?.id },
              })
            }
          >
            <ArrowLeftRight size={13} /> Transferir entre cuentas
          </GhostButton>
        )}
        <PrimaryButton onClick={() => setAccountEditing("")}>
          <Plus size={14} /> Nueva cuenta
        </PrimaryButton>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <StatTile value={formatMoney(summary.assets_cents, curr)} label="Activos" colour="#4ade80" />
        <StatTile value={formatMoney(summary.liabilities_cents, curr)} label="Pasivos" colour="#f2555a" />
        <StatTile
          value={formatMoney(summary.net_worth_cents, curr, true)}
          label="Patrimonio neto"
          colour={summary.net_worth_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)"}
        />
      </div>

      {!visible.length ? (
        <div className="rounded-xl border border-line bg-card p-8 text-center space-y-3">
          <p className="text-[14px] text-dim">Aún no tienes cuentas creadas.</p>
          <p className="text-[12px] text-faint">
            Crea cuentas de efectivo, banco o tarjetas de crédito para seguir saldos reales, transferencias y tu patrimonio neto.
          </p>
          <PrimaryButton onClick={() => setAccountEditing("")}>
            <Plus size={14} /> Crear primera cuenta
          </PrimaryButton>
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map((g) => (
            <section key={g.type} className="space-y-2.5">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-faint">
                {ACCOUNT_TYPE_ICONS[g.type]} {ACCOUNT_TYPE_LABELS[g.type]}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {g.items.map((acc) => {
                  const isCard = acc.type === "tarjeta_credito";
                  const utilPct = Math.round((acc.utilization ?? 0) * 100);
                  const barColour = utilPct >= 90 ? "#f2555a" : utilPct >= 70 ? "#ff9632" : "#38bdf8";
                  const isOpen = openMovId === acc.id;
                  const payFrom = accounts.find((a) => !a.archived && a.id !== acc.id && a.type !== "tarjeta_credito");

                  return (
                    <div
                      key={acc.id}
                      className="rounded-xl border border-line bg-card p-4 space-y-3"
                      style={{ opacity: acc.archived ? 0.65 : 1 }}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className="grid h-9 w-9 flex-none place-items-center rounded-lg text-[17px]"
                          style={{ background: `color-mix(in srgb, ${acc.colour} 18%, transparent)` }}
                        >
                          {acc.icon || ACCOUNT_TYPE_ICONS[acc.type]}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[14.5px] font-semibold text-text">{acc.name}</span>
                            {acc.archived && (
                              <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-faint">Archivada</span>
                            )}
                            {!acc.include_in_net_worth && (
                              <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-faint">Fuera de patrimonio</span>
                            )}
                          </div>
                          {acc.notes && <div className="truncate text-[11.5px] text-faint">{acc.notes}</div>}
                        </div>
                        <div className="text-right">
                          <div
                            className="font-mono text-[16px] font-semibold"
                            style={{ color: acc.balance_cents < 0 ? "var(--nv-danger)" : "var(--nv-text)" }}
                          >
                            {isCard && acc.debt_cents > 0
                              ? `-${formatMoney(acc.debt_cents, acc.currency)}`
                              : formatMoney(acc.balance_cents, acc.currency)}
                          </div>
                          <div className="text-[10.5px] text-faint">
                            {isCard ? "Deuda actual" : "Saldo"}
                          </div>
                        </div>
                      </div>

                      {isCard && acc.credit_limit_cents > 0 && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-dim font-mono">
                            <span>Uso: {utilPct}%</span>
                            <span>Disponible: {formatMoney(acc.available_credit_cents, acc.currency)}</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${Math.min(100, utilPct)}%`, backgroundColor: barColour }}
                            />
                          </div>
                          <div className="flex justify-between text-[10.5px] text-faint">
                            <span>Límite: {formatMoney(acc.credit_limit_cents, acc.currency)}</span>
                            <span>
                              {acc.cutoff_day ? `Corte día ${acc.cutoff_day}` : ""}
                              {acc.cutoff_day && acc.due_day ? " · " : ""}
                              {acc.due_day ? `Pago día ${acc.due_day}` : ""}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5">
                        {isCard && !acc.archived && payFrom && (
                          <GhostButton
                            onClick={() =>
                              edit({
                                day: todayIso(),
                                kind: "transferencia",
                                preset: {
                                  type: "transferencia",
                                  account_id: payFrom.id,
                                  to_account_id: acc.id,
                                  amount_cents: acc.debt_cents > 0 ? acc.debt_cents : undefined,
                                  what: `Pago ${acc.name}`,
                                },
                              })
                            }
                          >
                            <ArrowLeftRight size={12} /> Pagar tarjeta
                          </GhostButton>
                        )}
                        <GhostButton onClick={() => setReconcilingId(acc.id)}>
                          <Scale size={12} /> Conciliar
                        </GhostButton>
                        <GhostButton onClick={() => setAccountEditing(acc.id)}>
                          <Pencil size={12} /> Editar
                        </GhostButton>
                        <span className="flex-1" />
                        <GhostButton onClick={() => setOpenMovId(isOpen ? null : acc.id)}>
                          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Movimientos
                        </GhostButton>
                      </div>

                      {isOpen && (
                        <div className="pt-1">
                          <MovementTable withDate rows={accMovs.map((m) => ({ kind: "data", m }))} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <ReconcileDialog account={reconcilingAccount} onDone={reload} />
    </div>
  );
}
