// Informes: free-range report with comparison against another period, exportable to CSV.

import { BarChart3, Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { precedingRange, reportPresets, type ReportRange } from "../../lib/financeReportPeriods";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinPeriodReport, FinReportTotals } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { GhostButton, inputBase } from "../common/forms";
import { DeltaBadge, EmptyState, IconChip, ProgressBar } from "../common/kit";
import { cn } from "../ui";
import { exportCsv } from "./parts";

const pctChange = (now: number, before: number): number | null => (before > 0 ? ((now - before) / before) * 100 : null);

function Kpi({ label, value, delta, invert }: { label: string; value: string; delta: number | null; invert?: boolean }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
      <div className="text-[11.5px] text-dim">{label}</div>
      <div className="mt-0.5 font-mono text-[19px] font-semibold text-text">{value}</div>
      <div className="mt-1 h-5"><DeltaBadge value={delta} invert={invert} /></div>
    </div>
  );
}

function rangeLabel(r: ReportRange): string {
  return r.from === r.to ? r.from : `${r.from} → ${r.to}`;
}

export function Reports() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const toast = useApp((s) => s.toast);
  const today = todayIso();
  const presets = useMemo(() => reportPresets(today), [today]);

  const [presetId, setPresetId] = useState<string>("month");
  const [from, setFrom] = useState(presets[0]!.period.from);
  const [to, setTo] = useState(presets[0]!.period.to);
  const [compare, setCompare] = useState(true);
  const [prev, setPrev] = useState<ReportRange | null>(presets[0]!.previous);
  const [report, setReport] = useState<FinPeriodReport | null>(null);
  const [loading, setLoading] = useState(true);

  const currency = meta?.currency;
  const money = (cents: number) => formatMoney(cents, currency);

  const pick = (id: string) => {
    const p = presets.find((x) => x.id === id);
    if (!p) return;
    setPresetId(id);
    setFrom(p.period.from);
    setTo(p.period.to);
    setPrev(p.previous);
  };

  const editRange = (nextFrom: string, nextTo: string) => {
    setPresetId("custom");
    setFrom(nextFrom);
    setTo(nextTo);
    setPrev(precedingRange({ from: nextFrom, to: nextTo }));
  };

  const valid = Boolean(from && to && from <= to);

  useEffect(() => {
    if (!valid) return;
    let live = true;
    setLoading(true);
    api.finReport(from, to, compare && prev ? prev.from : "", compare && prev ? prev.to : "")
      .then((r) => { if (live) setReport(r); })
      .catch((e: Error) => { if (live) { setReport(null); toast("error", e.message); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [from, to, compare, prev, valid, version, toast]);

  const t: FinReportTotals | null = report?.totals ?? null;
  const p: FinReportTotals | null = report?.previous_totals ?? null;
  const biggestGrowth = report?.categories
    .filter((c) => c.delta_cents > 0 && c.previous_cents > 0)
    .sort((a, b) => b.delta_cents - a.delta_cents)[0];

  const handleExport = async () => {
    if (!report) return;
    const rows: Array<Array<string | number>> = report.categories.map((c) => [
      c.name,
      (c.spent_cents / 100).toFixed(2),
      report.previous ? (c.previous_cents / 100).toFixed(2) : "",
      report.previous ? (c.delta_cents / 100).toFixed(2) : "",
      c.delta_pct === null ? "" : c.delta_pct,
      c.share_pct,
    ]);
    try {
      const res = await exportCsv(
        `informe_${report.period.from}_${report.period.to}.csv`,
        ["Categoría", "Gasto", "Periodo anterior", "Diferencia", "Variación %", "% del gasto"],
        rows,
      );
      if (res.ok) toast("info", "Informe exportado.");
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5" data-testid="finance-reports">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <IconChip><BarChart3 size={16} /></IconChip>
          <h1 className="mr-2 text-[16px] font-semibold text-text">Informes</h1>
          {presets.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={presetId === x.id}
              onClick={() => pick(x.id)}
              className={cn(
                "rounded-lg border px-2.5 py-1 text-[12.5px] transition",
                presetId === x.id ? "border-accent bg-accent/10 text-text" : "border-line text-dim hover:bg-hover hover:text-text",
              )}
            >
              {x.label}
            </button>
          ))}
          <span className="flex-1" />
          <GhostButton onClick={() => void handleExport()} disabled={!report || report.categories.length === 0}>
            <Download size={13} /> Exportar CSV
          </GhostButton>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-dim">
          <label className="flex items-center gap-1.5">Desde
            <input type="date" aria-label="Desde" className={inputBase} value={from} max={to || undefined} onChange={(e) => editRange(e.target.value, to)} />
          </label>
          <label className="flex items-center gap-1.5">Hasta
            <input type="date" aria-label="Hasta" className={inputBase} value={to} min={from || undefined} onChange={(e) => editRange(from, e.target.value)} />
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
            Comparar con {prev ? rangeLabel(prev) : "el periodo anterior"}
          </label>
        </div>

        {!valid && <EmptyState title="Elige un rango válido." hint="La fecha de inicio debe ser anterior o igual a la de fin." />}
        {valid && loading && !report && <div className="py-10 text-center text-[13px] text-faint">Calculando informe…</div>}

        {valid && report && t && (
          <>
            <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
              <Kpi label="Ingresos" value={money(t.income_cents)} delta={p ? pctChange(t.income_cents, p.income_cents) : null} />
              <Kpi label="Gastos" value={money(t.spent_cents)} delta={p ? pctChange(t.spent_cents, p.spent_cents) : null} invert />
              <Kpi label="Balance" value={money(t.net_cents)} delta={p ? pctChange(t.net_cents, p.net_cents) : null} />
              <Kpi
                label="Tasa de ahorro"
                value={t.savings_rate_pct === null ? "—" : `${t.savings_rate_pct}%`}
                delta={p && t.savings_rate_pct !== null && p.savings_rate_pct !== null ? t.savings_rate_pct - p.savings_rate_pct : null}
              />
            </div>
            <p className="text-[12px] text-faint">
              {report.days} {report.days === 1 ? "día" : "días"} · {t.movement_count} movimientos · gasto medio {money(t.daily_spend_cents)}/día
              {biggestGrowth && ` · lo que más creció: ${biggestGrowth.name} (+${money(biggestGrowth.delta_cents)})`}
            </p>

            {report.categories.length === 0 ? (
              <EmptyState title="Sin gastos en este periodo." hint="Prueba con otro rango de fechas." />
            ) : (
              <div className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
                <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 border-b border-line px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  <span>Gasto por categoría</span>
                  <span className="w-24 text-right">Periodo</span>
                  <span className="w-28 text-right">{report.previous ? "Anterior" : ""}</span>
                </div>
                <div className="divide-y divide-line">
                  {report.categories.map((c) => (
                    <div key={c.id || "none"} data-report-category={c.name} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 px-4 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] text-text">{c.name}</span>
                          <span className="font-mono text-[11px] text-faint">{c.share_pct}%</span>
                        </div>
                        <ProgressBar value={c.spent_cents} max={report.categories[0]!.spent_cents || 1} colour={c.colour || "var(--nv-accent)"} height={5} label={`Peso de ${c.name}`} className="mt-1" />
                      </div>
                      <span className="w-24 text-right font-mono text-[13px] text-text">{money(c.spent_cents)}</span>
                      <span className="flex w-28 items-center justify-end gap-2 text-right font-mono text-[12px] text-dim">
                        {report.previous && (<>
                          {money(c.previous_cents)}
                          <DeltaBadge value={c.delta_pct} invert />
                        </>)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report.merchants.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
                <div className="border-b border-line px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-faint">Dónde más gastaste</div>
                <div className="divide-y divide-line">
                  {report.merchants.map((m) => (
                    <div key={m.what} className="flex items-center justify-between px-4 py-2 text-[13px]">
                      <span className="truncate text-text">{m.what}</span>
                      <span className="flex items-center gap-3 font-mono">
                        <span className="text-[11.5px] text-faint">{m.count} {m.count === 1 ? "vez" : "veces"}</span>
                        <span className="text-text">{money(m.total_cents)}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
