import type { ReactNode } from "react";
import { SmoothSparkline } from "./charts";
import { cn } from "../ui";
import { ink } from "../../lib/ink";

/**
 * Figure card. `value`/`label`/`colour`/`hint` keep their original meaning; the optional extras
 * (`delta`, `spark`, `icon`) add the Monarch-style trend row without touching existing callers.
 * The label sits above the value on screen but after it in the DOM, so text-based tests stay stable.
 */
export function StatTile({ value, label, colour, hint, delta, spark, icon, className }: {
  value: ReactNode;
  label: string;
  colour?: string;
  hint?: string;
  /** a pill next to the value, e.g. `<DeltaBadge value={4.2} />` */
  delta?: ReactNode;
  /** trend values drawn as a soft area under the figure */
  spark?: number[];
  icon?: ReactNode;
  className?: string;
}) {
  const accent = colour ?? "var(--nv-text)";
  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-2xl border border-line bg-card px-4 py-3.5 shadow-sm transition-colors hover:border-line-strong",
        className,
      )}
      title={hint}
    >
      <div className="flex items-baseline gap-2">
        <div className="text-[24px] font-semibold leading-tight tracking-tight" style={{ color: ink(accent) }}>{value}</div>
        {delta}
      </div>
      <div className="order-first mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-faint">
        {icon}
        {label}
      </div>
      {spark && spark.length >= 2 && (
        <div className="-mx-4 -mb-3.5 mt-2 opacity-90">
          <SmoothSparkline values={spark} colour={accent} height={34} strokeWidth={2} />
        </div>
      )}
    </div>
  );
}

export function Panel({ title, children, action, subtitle, icon, className }: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  subtitle?: string;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border border-line bg-card p-4 shadow-sm", className)}>
      <div className="mb-3.5 flex items-center gap-2.5">
        {icon}
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-text">{title}</h3>
          {subtitle && <p className="text-[11.5px] text-faint">{subtitle}</p>}
        </div>
        <div className="ml-auto">{action}</div>
      </div>
      {children}
    </section>
  );
}
