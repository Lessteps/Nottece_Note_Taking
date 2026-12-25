// Pieces shared by the Finanzas views.

import { ChevronDown, ChevronRight, Paperclip, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { formatMoney, parseMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinTotals, Movement } from "../../lib/types";
import { categoryOf, goalOf, accountOf, useFinance } from "../../store/finance";
import { EmptyState } from "../common/kit";
import { StatTile } from "../common/StatTile";
import { cn } from "../ui";
import { inputBase } from "../common/forms";
import { ink } from "../../lib/ink";

export const TYPE_COLOURS = {
  gasto: "#f2555a",
  ingreso: "#4ade80",
  ahorro: "#eab308",
  retiro: "#ff9632",
  transferencia: "#38bdf8",
} as const;
export const TYPE_LABELS = {
  gasto: "Gasto",
  ingreso: "Ingreso",
  ahorro: "Ahorro",
  retiro: "Retiro",
  transferencia: "Transferencia",
} as const;

/** Amount field: accepts 12.500, 12500 or 12,5k and shows $ 12.500. */
export function MoneyInput({ value, onChange, className, placeholder = "$ 0", autoFocus, onEnter, label }: {
  value: number | null; onChange: (cents: number | null) => void; className?: string; placeholder?: string;
  autoFocus?: boolean; onEnter?: () => void; label?: string;
}) {
  const curr = useFinance((s) => s.meta?.currency);
  const [text, setText] = useState(value ? formatMoney(value, curr) : "");
  const [bad, setBad] = useState(false);
  useEffect(() => {
    // Reflect outside changes (a reset, a preset) unless the user is typing a different value.
    if (value === null) setText("");
    else if (parseMoney(text) !== value) setText(formatMoney(value, curr));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, curr]);
  const commit = (t: string) => {
    const cents = parseMoney(t);
    setBad(Boolean(t.trim()) && cents === null);
    onChange(cents);
    return cents;
  };
  return (
    <input
      aria-label={label ?? "Importe"}
      autoFocus={autoFocus}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        commit(e.target.value);
      }}
      onBlur={() => {
        const c = commit(text);
        if (c !== null) setText(formatMoney(c, curr));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && onEnter) {
          commit(text);
          onEnter();
        }
      }}
      className={cn(inputBase, "text-right font-mono", bad && "border-danger", className)}
    />
  );
}

export type TileKey = "gasto" | "ingreso" | "ahorro" | "balance" | "disponible";

const TILE_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
};

/** Cuatro cifras o un subconjunto (el Diario solo enseña Gastos + Ahorro). */
export function Tiles({ t, daily, only }: { t: FinTotals; daily?: boolean; only?: TileKey[] }) {
  const meta = useFinance((s) => s.meta);
  const curr = meta?.currency;
  const keys = only ?? (["gasto", "ingreso", "ahorro", "balance"] as TileKey[]);
  const n = keys.length;
  const show = (k: TileKey) => keys.includes(k);
  const dispHint = t.ahorro > 0 || t.retiro > 0 ? `Caja disponible: ${formatMoney(t.disponible, curr, true)}` : undefined;
  return (
    <div className={cn("grid gap-3", TILE_COLS[n] ?? "grid-cols-4")}>
      {show("gasto") && <StatTile value={formatMoney(t.gasto, curr)} label="Gastos" colour={TYPE_COLOURS.gasto} />}
      {show("ingreso") && <StatTile value={formatMoney(t.ingreso, curr)} label="Ingresos" colour={TYPE_COLOURS.ingreso} />}
      {show("ahorro") && <StatTile value={formatMoney(t.ahorro - t.retiro, curr)} label={daily ? "Ahorro" : "Ahorro neto"} colour={TYPE_COLOURS.ahorro} />}
      {show("balance") && <StatTile value={formatMoney(t.balance, curr, true)} label={daily ? "Flujo neto del día" : "Flujo neto"} colour={t.balance >= 0 ? "var(--nv-mint)" : "var(--nv-danger)"} hint={dispHint} />}
      {show("disponible") && <StatTile value={formatMoney(t.disponible, curr, true)} label="Caja disponible" colour={t.disponible >= 0 ? "var(--nv-mint)" : "var(--nv-danger)"} />}
    </div>
  );
}

export function totals(ms: Movement[]): FinTotals {
  const t: FinTotals = {
    gasto: 0,
    ingreso: 0,
    ahorro: 0,
    retiro: 0,
    transferencia: 0,
    balance: 0,
    neto: 0,
    disponible: 0,
  };
  for (const m of ms) t[m.type] += m.amount_cents;
  t.neto = t.ingreso - t.gasto;
  t.disponible = t.neto - t.ahorro + t.retiro;
  t.balance = t.neto;
  return t;
}

export function signed(m: Movement): number {
  if (m.type === "transferencia") return 0;
  return m.type === "gasto" || m.type === "ahorro" ? -m.amount_cents : m.amount_cents;
}

export function categoryText(m: Movement): string {
  const meta = useFinance.getState().meta;
  if (m.type === "transferencia") {
    const from = accountOf(meta, m.account_id);
    const to = accountOf(meta, m.to_account_id);
    return `${from?.name ?? "Origen"} → ${to?.name ?? "Destino"}`;
  }
  if (m.splits && m.splits.length > 0) {
    return `Dividido (${m.splits.length})`;
  }
  if (m.goal) {
    const g = goalOf(meta, m.goal);
    return g ? `${g.name}` : "Meta";
  }
  const c = categoryOf(meta, m.category);
  if (c) return `${c.name}`.trim();
  return m.type === "gasto" || m.type === "ingreso" ? "—" : "Ahorro general";
}

export interface GroupedRow { kind: "group" | "data" | "subtotal" | "total"; label?: string; m?: Movement; amount?: number }

/** Movement table; groups (days) with subtotals and a final total when asked.
 * Cuatro columnas (Fecha·Detalle·Categoría·Importe): la hora y el tipo viven
 * en el desplegable de la fila, y sin sitio la categoría también. */
export function MovementTable({ rows, withDate }: { rows: GroupedRow[]; withDate?: boolean }) {
  const edit = useFinance((s) => s.edit);
  const meta = useFinance((s) => s.meta);
  const curr = meta?.currency;
  const [openId, setOpenId] = useState<string | null>(null);
  const cols = withDate
    ? "grid-cols-[48px_minmax(0,1fr)_110px_30px_24px] @md:grid-cols-[88px_minmax(0,1fr)_150px_110px_30px_24px]"
    : "grid-cols-[minmax(0,1fr)_110px_30px_24px] @md:grid-cols-[minmax(0,1fr)_150px_110px_30px_24px]";
  return (
    <div className="@container overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
      <div className={cn("grid border-b border-line bg-elevated/40 px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-faint", cols)}>
        {withDate && <span>Fecha</span>}<span>Detalle</span><span className="hidden @md:block">Categoría</span><span className="text-right">Importe</span><span aria-label="Adjunto"><Paperclip size={12} /></span><span />
      </div>
      {rows.map((r, i) => {
        if (r.kind === "group") return <div key={i} className="bg-elevated/60 px-3 py-1 text-[11.5px] font-semibold text-dim">{r.label}</div>;
        if (r.kind !== "data") {
          return (
            <div key={i} className={cn("flex items-center border-b border-line px-3 py-1.5 text-[12px] last:border-b-0", r.kind === "total" ? "font-semibold text-text" : "text-faint")}>
              <span className="flex-1 truncate">{r.label}</span>
              <span className="font-mono" style={{ color: (r.amount ?? 0) >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}>{formatMoney(r.amount ?? 0, curr, true)}</span>
            </div>
          );
        }
        const m = r.m!;
        const open = openId === m.id;
        const detail = [m.what, m.reason].filter(Boolean).join(" — ");
        return (
          <div key={m.id} className="border-b border-line last:border-b-0">
            <button type="button" aria-expanded={open}
              onClick={() => setOpenId(open ? null : m.id)}
              title="Ver detalle"
              className={cn("group grid w-full items-center px-3 py-1.5 text-left text-[12.5px] hover:bg-hover", cols)}>
              {withDate && <span className="text-[11.5px] text-faint">{m.date.slice(5)}</span>}
              <span className="flex min-w-0 items-center gap-2 text-text">
                <i aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: TYPE_COLOURS[m.type] }} />
                <span className="truncate"><span className="sr-only">{TYPE_LABELS[m.type]} </span>{detail || "—"}</span>
              </span>
              <span className="hidden truncate text-dim @md:block">{categoryText(m)}</span>
              <span className="text-right font-mono" style={{ color: ink(TYPE_COLOURS[m.type]) }}>
                {m.type === "transferencia" ? formatMoney(m.amount_cents, curr) : formatMoney(signed(m), curr, true)}
              </span>
              <span className="text-faint">{m.attachments.length ? <span className="flex items-center gap-0.5 text-[11px]"><Paperclip size={11} />{m.attachments.length}</span> : ""}</span>
              <span className="flex items-center justify-end text-faint">
                {open ? (
                  <ChevronDown size={13} className="text-dim" />
                ) : (
                  <span className="flex items-center">
                    <Pencil size={11} className="mr-1 hidden transition-opacity group-hover:inline opacity-70" />
                    <ChevronRight size={13} className="text-faint/60 transition-transform group-hover:text-text group-hover:translate-x-0.5" />
                  </span>
                )}
              </span>
            </button>
            {open && (
              <div className="space-y-1.5 px-3 pb-2.5 pt-0.5 text-[12px]">
                <div className="flex flex-wrap items-center gap-2 text-dim">
                  <span style={{ color: ink(TYPE_COLOURS[m.type]) }}>{TYPE_LABELS[m.type]}</span>
                  <span className="@md:hidden">{categoryText(m)}</span>
                  {m.time && <span className="font-mono">{m.time}</span>}
                  {m.account_id && m.type !== "transferencia" && (() => {
                    const acc = accountOf(meta, m.account_id);
                    return acc ? (
                      <span className="rounded bg-elevated px-1.5 py-0.5 text-[11px] text-dim">
                        {acc.name}
                      </span>
                    ) : null;
                  })()}
                  {m.reason && m.what && <span className="truncate text-faint">{m.what}</span>}
                </div>
                {m.splits && m.splits.length > 0 && (
                  <div className="space-y-0.5 rounded-lg border border-line/60 bg-surface/60 px-2.5 py-1.5 text-[11px] text-dim">
                    {m.splits.map((s, idx) => {
                      const c = categoryOf(meta, s.category);
                      return (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {c ? `${c.name}` : "Sin categoría"}
                            {s.note ? ` · ${s.note}` : ""}
                          </span>
                          <span className="font-mono text-text">{formatMoney(s.amount_cents, curr)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {m.tags && m.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {m.tags.map((tag) => (
                      <span key={tag} className="rounded-full border border-line bg-elevated/70 px-2 py-0.5 font-mono text-[10.5px] text-dim">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => edit({ day: m.date, kind: m.type, movement: m })}
                    className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-dim hover:bg-hover hover:text-text">
                    Editar
                  </button>
                  <button type="button" title="Abrir una copia para hoy en el formulario"
                    onClick={() => edit({
                      day: todayIso(), kind: m.type,
                      preset: {
                        type: m.type, amount_cents: m.amount_cents, what: m.what, category: m.category,
                        goal: m.goal, account_id: m.account_id, to_account_id: m.to_account_id,
                        tags: m.tags, splits: m.splits, reason: m.reason, time: m.time,
                      },
                    })}
                    className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-dim hover:bg-hover hover:text-text">
                    Duplicar
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {!rows.length && <EmptyState className="m-4 border-0" icon={<Paperclip size={18} />} title="Sin movimientos." hint="Registra uno con el registro rápido o escanea una factura." />}
    </div>
  );
}

export { exportCsv } from "../../lib/exportCsv";

export async function exportJson(name: string, data: unknown) {
  const text = JSON.stringify(data, null, 2);
  const { api } = await import("../../lib/bridge");
  const res = await api.saveTextAs(name, text);
  if (res.fallback) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }
  return res;
}
