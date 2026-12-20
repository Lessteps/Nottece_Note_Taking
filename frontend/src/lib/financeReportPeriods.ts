// Period presets for the finance report. Pure date arithmetic shared by the UI (no vault access).

export interface ReportRange {
  from: string;
  to: string;
}

export interface ReportPreset {
  id: string;
  label: string;
  period: ReportRange;
  previous: ReportRange;
}

const pad = (n: number): string => String(n).padStart(2, "0");
const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseDay(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) || iso(d) !== s ? null : d;
}

/** The same calendar day `months` earlier, clamped to the end of a shorter month (Mar 31 → Feb 28). */
export function shiftMonths(day: string, months: number): string {
  const d = parseDay(day) ?? new Date();
  const target = new Date(d.getFullYear(), d.getMonth() - months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), last));
  return iso(target);
}

/** Immediately preceding range with the same number of days. */
export function precedingRange(r: ReportRange): ReportRange | null {
  const a = parseDay(r.from);
  const b = parseDay(r.to);
  if (!a || !b || b < a) return null;
  const days = Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
  const end = new Date(a.getFullYear(), a.getMonth(), a.getDate() - 1);
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1));
  return { from: iso(start), to: iso(end) };
}

export function reportPresets(today: string): ReportPreset[] {
  const t = parseDay(today) ?? new Date();
  const y = t.getFullYear();
  const m = t.getMonth();
  const monthStart = iso(new Date(y, m, 1));
  const quarterStart = iso(new Date(y, m - (m % 3), 1));
  const lastMonthStart = iso(new Date(y, m - 1, 1));
  const lastMonthEnd = iso(new Date(y, m, 0));
  const last90 = iso(new Date(y, m, t.getDate() - 89));
  const toDate = (from: string, shift: number): ReportPreset["period"] & { previous: ReportRange } => ({
    from,
    to: today,
    previous: { from: shiftMonths(from, shift), to: shiftMonths(today, shift) },
  });
  const month = toDate(monthStart, 1);
  const quarter = toDate(quarterStart, 3);
  const year = toDate(iso(new Date(y, 0, 1)), 12);
  return [
    { id: "month", label: "Este mes", period: { from: month.from, to: month.to }, previous: month.previous },
    {
      id: "last-month",
      label: "Mes pasado",
      period: { from: lastMonthStart, to: lastMonthEnd },
      previous: { from: shiftMonths(lastMonthStart, 1), to: iso(new Date(y, m - 1, 0)) },
    },
    { id: "quarter", label: "Este trimestre", period: { from: quarter.from, to: quarter.to }, previous: quarter.previous },
    { id: "last-90", label: "Últimos 90 días", period: { from: last90, to: today }, previous: precedingRange({ from: last90, to: today })! },
    { id: "year", label: "Este año", period: { from: year.from, to: year.to }, previous: year.previous },
  ];
}
