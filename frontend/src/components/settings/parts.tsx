// The pieces every section of Settings is made of: a titled group of rows, and one control per row.
import type { ReactNode } from "react";
import { cn } from "../ui";

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section aria-label={title} data-setting={title} className="space-y-2">
      {title && <h3 className="px-1 text-[12px] font-semibold text-dim">{title}</h3>}
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{children}</div>
    </section>
  );
}

/** A setting: what it is on the left, its control on the right (below, when there is no room). */
export function Row({ label, hint, children, testId }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 px-4 py-3 data-found:bg-accent-soft" data-testid={testId} data-setting={typeof label === "string" ? label : undefined}>
      <div className="min-w-0 flex-1 basis-60">
        <div className="text-[13px] font-medium text-text">{label}</div>
        {hint && <div className="mt-0.5 text-[12px] leading-relaxed text-dim">{hint}</div>}
      </div>
      {children && <div className="flex max-w-full flex-none flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Switch({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 flex-none rounded-full border transition-colors disabled:opacity-50",
        checked ? "border-accent bg-accent" : "border-line-strong bg-elevated")}>
      <span className={cn("absolute top-0.5 h-[18px] w-[18px] rounded-full transition-[left]", checked ? "left-[22px] bg-white" : "left-0.5 bg-dim")} />
    </button>
  );
}

/** One of a few options, all in sight. */
export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border border-line bg-panel p-0.5">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}
          className={cn("h-7 rounded-md px-3 text-[12.5px] font-medium transition-colors", o.id === value ? "bg-accent-soft text-accent-text" : "text-dim hover:text-text")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
