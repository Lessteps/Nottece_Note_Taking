// Plates per side for a weight: type the target, pick the bar, see what to load.

import { useEffect, useState } from "react";
import { BAR_OPTIONS, platesFor } from "../../lib/plateCalculator";
import { inputBase } from "../common/forms";
import { cn } from "../ui";

/** Competition colours, so the chips read like the plates on the rack. */
const PLATE_COLOUR: Record<string, string> = {
  "25": "#dc2626",
  "20": "#2563eb",
  "15": "#eab308",
  "10": "#15803d",
  "5": "#e5e7eb",
  "2.5": "#374151",
  "1.25": "#9ca3af",
};

export function PlateCalculator({ initial, onClose }: { initial: number; onClose: () => void }) {
  const [target, setTarget] = useState(initial > 0 ? String(initial) : "");
  const [bar, setBar] = useState(20);
  useEffect(() => {
    if (initial > 0) setTarget(String(initial));
  }, [initial]);
  const value = Number(target.replace(",", "."));
  const load = Number.isFinite(value) && value > 0 ? platesFor(value, bar) : null;
  return (
    <div data-plate-calculator className="ml-7 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-[12px]">
      <label className="flex items-center gap-1.5 text-dim">
        Peso
        <input
          aria-label="Peso objetivo"
          className={cn(inputBase, "w-20 py-0.5 text-right text-[12px]")}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        kg
      </label>
      <label className="flex items-center gap-1.5 text-dim">
        Barra
        <select
          aria-label="Barra"
          value={bar}
          onChange={(e) => setBar(Number(e.target.value))}
          className="rounded-md border border-line bg-card px-1 py-0.5 text-[12px] text-text"
        >
          {BAR_OPTIONS.map((b) => (
            <option key={b} value={b}>{b} kg</option>
          ))}
        </select>
      </label>
      <div data-plates className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {load && load.perSide.length === 0 && <span className="text-faint">Solo la barra</span>}
        {load?.perSide.map((p, i) => (
          <span
            key={i}
            data-plate={p}
            className="rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold"
            style={{ background: PLATE_COLOUR[String(p)] ?? "#6b7280", color: p === 1.25 || p === 5 || p === 15 ? "#111" : "#fff" }}
          >
            {p}
          </span>
        ))}
        {load && load.perSide.length > 0 && <span className="text-faint">por lado</span>}
      </div>
      {load && !load.exact && (
        <span data-plates-inexact className="text-amber-400">Lo más cercano: {load.total} kg</span>
      )}
      <button type="button" onClick={onClose} className="rounded-md px-1.5 py-0.5 text-faint hover:bg-hover hover:text-text">
        Cerrar
      </button>
    </div>
  );
}
