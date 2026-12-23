// Visual building blocks shared by the finance screens (YNAB/Monarch-style):
// status progress bars, delta pills, empty states and a coloured icon chip.

import type { ReactNode } from "react";
import { cn } from "../ui";
import { ink } from "../../lib/ink";

export type Tone = "good" | "warn" | "bad" | "neutral";

export const TONE_COLOUR: Record<Tone, string> = {
  good: "var(--nv-mint)",
  warn: "var(--nv-warn, #ff9632)",
  bad: "var(--nv-danger)",
  neutral: "var(--nv-dim)",
};

/** Tone for a "spent / limit" ratio: calm below 75%, amber up to the limit, red beyond it. */
export function ratioTone(ratio: number): Tone {
  if (ratio >= 1) return "bad";
  if (ratio >= 0.75) return "warn";
  return "good";
}

/** Horizontal status bar. `value`/`max` give the fill; the colour follows `tone` or, by default, the ratio. */
export function ProgressBar({ value, max, tone, colour, height = 8, label, className }: {
  value: number;
  max: number;
  tone?: Tone;
  colour?: string;
  height?: number;
  label?: string;
  className?: string;
}) {
  const ratio = max > 0 ? value / max : 0;
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  const fill = colour ?? TONE_COLOUR[tone ?? ratioTone(ratio)];
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn("w-full overflow-hidden rounded-full bg-elevated", className)}
      style={{ height }}
    >
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: fill }} />
    </div>
  );
}

/** Small ▲/▼ pill. `invert` flips the meaning (for expenses, up is bad). Renders nothing without a value. */
export function DeltaBadge({ value, suffix = "%", invert, className }: {
  value: number | null | undefined;
  suffix?: string;
  invert?: boolean;
  className?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const up = value > 0;
  const flat = value === 0;
  const good = flat ? null : invert ? !up : up;
  const colour = good === null ? "var(--nv-dim)" : good ? "var(--nv-mint)" : "var(--nv-danger)";
  const shown = Math.abs(Math.round(value * 10) / 10);
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold", className)}
      style={{ color: ink(colour), background: `color-mix(in srgb, ${colour} 14%, transparent)` }}
    >
      <span aria-hidden>{flat ? "–" : up ? "▲" : "▼"}</span>
      {shown}
      {suffix}
    </span>
  );
}

/** Rounded square holding an icon, tinted with `colour`. */
export function IconChip({ children, colour = "var(--nv-accent)", size = 32 }: {
  children: ReactNode;
  colour?: string;
  size?: number;
}) {
  return (
    <span
      aria-hidden
      className="grid flex-none place-items-center rounded-xl"
      style={{ width: size, height: size, color: ink(colour), background: `color-mix(in srgb, ${colour} 16%, transparent)` }}
    >
      {children}
    </span>
  );
}

/** A friendly "nothing here yet" block with an optional call to action. */
export function EmptyState({ icon, title, hint, action, className }: {
  icon?: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-8 text-center", className)}>
      {icon && <IconChip size={40}>{icon}</IconChip>}
      <div className="text-[13.5px] font-semibold text-text">{title}</div>
      {hint && <p className="max-w-sm text-[12.5px] text-faint">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
