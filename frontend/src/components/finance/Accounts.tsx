// Accounts view: assets, liabilities, net worth, credit card utilization, transfers, and reconciliation.

import { ArrowLeftRight, ChevronDown, ChevronRight, Landmark, Pencil, Plus, Scale } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinAccountsSummary, FinAccountType, FinAccountWithBalance, Movement } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { GhostButton, PrimaryButton } from "../common/forms";
import { IconChip, ProgressBar } from "../common/kit";
import { ACCOUNT_TYPE_ICONS, ACCOUNT_TYPE_LABELS } from "./AccountDialog";
import { ReconcileDialog } from "./ReconcileDialog";
import { MovementTable } from "./parts";
import { ink } from "../../lib/ink";

const GROUP_ORDER: FinAccountType[] = [
  "banco",
  "efectivo",
  "billetera",
  "ahorro",
  "inversion",
  "tarjeta_credito",
];

const TYPE_COLOUR: Record<FinAccountType, string> = {
  banco: "#38bdf8",
  efectivo: "#4ade80",
  billetera: "#a78bfa",
  ahorro: "#eab308",
  inversion: "#f472b6",
  tarjeta_credito: "#f2555a",
};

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

  const live = accounts.filter((a) => !a.archived && a.include_in_net_worth && a.currency === curr);
  const composition = GROUP_ORDER.filter((t) => t !== "tarjeta_credito")
    .map((type) => ({ type, cents: live.filter((a) => a.type === type && a.balance_cents > 0).reduce((n, a) => n + a.balance_cents, 0) }))
    .filter((c) => c.cents > 0);
  const assetTotal = composition.reduce((n, c) => n + c.cents, 0);
  const liquid = live.filter((a) => a.type === "banco" || a.type === "efectivo" || a.type === "billetera").reduce((n, a) => n + Math.max(0, a.balance_cents), 0);
  const cards = live.filter((a) => a.type === "tarjeta_credito");
  const cardDebt = cards.reduce((n, a) => n + a.debt_cents, 0);
  const cardLimit = cards.reduce((n, a) => n + a.credit_limit_cents, 0);

  const grouped = GROUP_ORDER.map((type) => ({
    type,
    items: visible.filter((a) => a.type === type),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h1 className="text-[21px] font-semibold leading-tight text-text">Cuentas</h1>
          <p className="text-[12.5px] text-dim" data-accounts-headline>
            {summary.account_count} {summary.account_count === 1 ? "cuenta" : "cuentas"}
            {summary.liabilities_cents > 0 && summary.assets_cents > 0
              ? ` · las deudas son el ${Math.round((summary.liabilities_cents / summary.assets_cents) * 100)}% de tus activos`
              : ""}
          </p>
        </div>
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

      <section className="rounded-2xl border border-line bg-card px-4 py-3.5 shadow-sm" data-accounts-summary>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 @xl:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="col-span-2 @xl:col-span-1">
            <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Patrimonio neto</div>
            <div
              className="whitespace-nowrap text-[28px] font-semibold leading-tight tracking-tight"
              style={{ color: summary.net_worth_cents >= 0 ? "var(--nv-text)" : "var(--nv-danger)" }}
            >
              {formatMoney(summary.net_worth_cents, curr, summary.net_worth_cents < 0)}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Activos</div>
            <div className="text-[20px] font-semibold leading-tight text-mint">{formatMoney(summary.assets_cents, curr)}</div>
            <div className="text-[11px] text-faint">liquidez {formatMoney(liquid, curr)}</div>
          </div>
          <div>
            <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Pasivos</div>
            <div className="text-[20px] font-semibold leading-tight text-danger">{formatMoney(summary.liabilities_cents, curr)}</div>
            <div className="text-[11px] text-faint">
              {cardLimit > 0 ? `${Math.round((cardDebt / cardLimit) * 100)}% del crédito usado` : "sin tarjetas con límite"}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Cobertura</div>
            <div className="text-[20px] font-semibold leading-tight text-text">
              {summary.liabilities_cents > 0 ? `${(summary.assets_cents / summary.liabilities_cents).toFixed(1)}×` : "—"}
            </div>
            <div className="text-[11px] text-faint">activos / pasivos</div>
          </div>
        </div>
        {composition.length > 0 && (
          <div className="mt-3" data-accounts-composition>
            <div className="flex h-2 overflow-hidden rounded-full bg-elevated" role="img" aria-label="Composición de activos">
              {composition.map((c) => (
                <div key={c.type} style={{ width: `${(c.cents / assetTotal) * 100}%`, background: TYPE_COLOUR[c.type] }} title={`${ACCOUNT_TYPE_LABELS[c.type]}: ${formatMoney(c.cents, curr)}`} />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-dim">
              {composition.map((c) => (
                <span key={c.type} className="inline-flex items-center gap-1.5">
                  <i className="h-2 w-2 rounded-full" style={{ background: TYPE_COLOUR[c.type] }} />
                  {ACCOUNT_TYPE_LABELS[c.type]}
                  <b className="font-mono text-text">{Math.round((c.cents / assetTotal) * 100)}%</b>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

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
        <div className="space-y-4">
          {grouped.map((g) => {
            const groupTotal = g.items.reduce((a, x) => a + (x.type === "tarjeta_credito" ? -x.debt_cents : x.balance_cents), 0);
            return (
            <section key={g.type} className="rounded-2xl border border-line bg-card shadow-sm">
              <h2 className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[12.5px] font-semibold text-text">
                <IconChip colour={TYPE_COLOUR[g.type]} size={24}><Landmark size={13} /></IconChip>
                <span className="inline-flex items-center gap-1.5">{(() => { const I = ACCOUNT_TYPE_ICONS[g.type]; return <I size={12} />; })()} {ACCOUNT_TYPE_LABELS[g.type]}</span>
                <span className="rounded-full bg-elevated px-1.5 font-mono text-[10.5px] font-medium text-faint">{g.items.length}</span>
                <span className="ml-auto font-mono text-[13px]" style={{ color: groupTotal < 0 ? "var(--nv-danger)" : "var(--nv-text)" }}>
                  {formatMoney(groupTotal, curr, groupTotal < 0)}
                </span>
              </h2>
              <div className="divide-y divide-line">
                {g.items.map((acc) => {
                  const isCard = acc.type === "tarjeta_credito";
                  const utilPct = Math.round((acc.utilization ?? 0) * 100);
                  const barColour = utilPct >= 90 ? "#f2555a" : utilPct >= 70 ? "#ff9632" : "#38bdf8";
                  const isOpen = openMovId === acc.id;
                  const payFrom = accounts.find((a) => !a.archived && a.id !== acc.id && a.type !== "tarjeta_credito");

                  return (
                    <div
                      key={acc.id}
                      data-account-row={acc.id}
                      className="px-4 py-2.5"
                      style={{ opacity: acc.archived ? 0.65 : 1 }}
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span
                          className="grid h-9 w-9 flex-none place-items-center rounded-xl text-[17px]"
                          style={{ background: `color-mix(in srgb, ${acc.colour} 18%, transparent)` }}
                        >
                          {(() => { const I = ACCOUNT_TYPE_ICONS[acc.type]; return <I size={17} style={{ color: ink(acc.colour) }} />; })()}
                        </span>
                        <div className="min-w-[140px] flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="truncate text-[14px] font-semibold text-text">{acc.name}</span>
                            <span className="rounded bg-elevated px-1.5 py-px font-mono text-[10px] text-faint">{acc.currency}</span>
                            {acc.archived && (
                              <span className="rounded bg-elevated px-1.5 py-px text-[10px] text-faint">Archivada</span>
                            )}
                            {!acc.include_in_net_worth && (
                              <span className="rounded bg-elevated px-1.5 py-px text-[10px] text-faint">Fuera de patrimonio</span>
                            )}
                          </div>
                          {acc.notes && <div className="truncate text-[11.5px] text-faint">{acc.notes}</div>}
                        </div>
                        <div className="text-right">
                          <div
                            className="font-mono text-[15px] font-semibold"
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
                        <div className="flex flex-wrap items-center gap-1">
                          {isCard && !acc.archived && payFrom && (
                            <GhostButton
                              className="py-0.5 text-[11.5px]"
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
                          <GhostButton className="py-0.5 text-[11.5px]" onClick={() => setReconcilingId(acc.id)}>
                            <Scale size={12} /> Conciliar
                          </GhostButton>
                          <GhostButton className="py-0.5 text-[11.5px]" onClick={() => setAccountEditing(acc.id)}>
                            <Pencil size={12} /> Editar
                          </GhostButton>
                          <GhostButton className="py-0.5 text-[11.5px]" onClick={() => setOpenMovId(isOpen ? null : acc.id)}>
                            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Movimientos
                          </GhostButton>
                        </div>
                      </div>

                      {isCard && acc.credit_limit_cents > 0 && (
                        <div className="mt-2 grid items-center gap-x-4 gap-y-1 pl-12 @md:grid-cols-[minmax(120px,1fr)_auto]">
                          <ProgressBar value={utilPct} max={100} colour={barColour} height={6} label={`Uso de ${acc.name}`} />
                          <div className="flex flex-wrap gap-x-3 font-mono text-[11px] text-dim">
                            <span>Uso: {utilPct}%</span>
                            <span>Disponible: {formatMoney(acc.available_credit_cents, acc.currency)}</span>
                            <span className="text-faint">Límite: {formatMoney(acc.credit_limit_cents, acc.currency)}</span>
                            <span className="text-faint">
                              {acc.cutoff_day ? `Corte día ${acc.cutoff_day}` : ""}
                              {acc.cutoff_day && acc.due_day ? " · " : ""}
                              {acc.due_day ? `Pago día ${acc.due_day}` : ""}
                            </span>
                          </div>
                        </div>
                      )}

                      {isOpen && (
                        <div className="pt-2">
                          <MovementTable withDate rows={accMovs.map((m) => ({ kind: "data", m }))} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
            );
          })}
        </div>
      )}

      <ReconcileDialog account={reconcilingAccount} onDone={reload} />
    </div>
  );
}
