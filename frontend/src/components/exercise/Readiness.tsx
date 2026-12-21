// The adaptive day: the morning check-in and today's session adapted to it, with the reasons.

import { useEffect, useState } from "react";
import { api, type DayReadiness } from "../../lib/bridge";
import { cn } from "../ui";
import { PLAN_LABELS, type SessionPlan } from "../../lib/readiness";
import { useFail } from "./parts";

const SLEEP_OPTIONS = [4, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 10];
const ENERGY = ["Agotado", "Cansado", "Normal", "Bien", "A tope"];
const SORENESS = ["Nada", "Poco", "Algo", "Bastante", "Mucho"];
const PLANS: SessionPlan[] = ["full", "reduced", "express", "push"];

/** Loads today's readiness; `version` reloads it after the day changes. */
export function useReadiness(date: string, enabled: boolean, version = 0) {
  const fail = useFail();
  const [state, setState] = useState<DayReadiness | null>(null);
  useEffect(() => {
    if (!enabled) {
      setState(null);
      return;
    }
    let alive = true;
    api.exReadiness(date).then((r) => alive && setState(r)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [date, enabled, version]);
  const save = (fields: Parameters<typeof api.exCheckinSave>[1]) =>
    api.exCheckinSave(date, fields).then(setState).catch(fail);
  return { readiness: state, save };
}

function Scale({ label, names, value, onPick }: { label: string; names: string[]; value: number; onPick: (n: number) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="w-28 text-[12px] text-dim">{label}</span>
      {names.map((name, i) => (
        <button key={name} type="button" role="radio" aria-checked={value === i + 1} onClick={() => onPick(i + 1)}
          className={cn("rounded-full border px-2.5 py-0.5 text-[12px]",
            value === i + 1 ? "border-sky-400 bg-sky-500/15 text-sky-200" : "border-line text-dim hover:bg-hover hover:text-text")}>
          {name}
        </button>
      ))}
    </div>
  );
}

function CheckInForm({ onSave }: { onSave: (c: { sleep_h: number; energy: number; soreness: number }) => void }) {
  const [sleep, setSleep] = useState(7);
  const [energy, setEnergy] = useState(0);
  const [soreness, setSoreness] = useState(0);
  return (
    <div data-checkin-form className="space-y-2">
      <p className="text-[12.5px] text-dim">¿Cómo llegas hoy? Con esto, tu comida de ayer y tu calendario, ajusto la sesión.</p>
      <label className="flex items-center gap-1.5 text-[12px] text-dim">
        <span className="w-28">Horas de sueño</span>
        <select aria-label="Horas de sueño" value={sleep} onChange={(e) => setSleep(Number(e.target.value))}
          className="rounded-md border border-line bg-transparent px-2 py-0.5 text-[12px] text-text">
          {SLEEP_OPTIONS.map((h) => <option key={h} value={h}>{String(h).replace(".", ",")} h</option>)}
        </select>
      </label>
      <Scale label="Energía" names={ENERGY} value={energy} onPick={setEnergy} />
      <Scale label="Dolor muscular" names={SORENESS} value={soreness} onPick={setSoreness} />
      <button type="button" disabled={!energy || !soreness} onClick={() => onSave({ sleep_h: sleep, energy, soreness })}
        className="rounded-md bg-sky-500/80 px-3 py-1 text-[12.5px] font-semibold text-white disabled:opacity-40">
        Ajustar mi sesión
      </button>
    </div>
  );
}

/** The card above today's session: the check-in, then the score, the plan and why. */
export function ReadinessCard({ readiness, onSave }: {
  readiness: DayReadiness;
  onSave: (fields: Parameters<typeof api.exCheckinSave>[1]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { checkin, readiness: r, plan, suggested_plan } = readiness;
  return (
    <section data-readiness={plan} className="rounded-2xl border border-sky-500/30 bg-card px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold text-text">Tu día de hoy</span>
        {checkin && !editing && (
          <>
            <span data-readiness-score className={cn("rounded-full px-2 py-0.5 font-mono text-[12px]",
              r.level === "baja" ? "bg-amber-500/15 text-amber-300" : r.level === "alta" ? "bg-mint/15 text-mint" : "bg-elevated text-dim")}>
              {r.score} %
            </span>
            <span className="flex-1" />
            <button type="button" onClick={() => setEditing(true)} className="text-[11.5px] text-faint hover:text-text">
              Cambiar respuestas
            </button>
          </>
        )}
      </div>
      {!checkin || editing ? (
        <CheckInForm onSave={(c) => {
          setEditing(false);
          onSave(c);
        }} />
      ) : (
        <div className="space-y-2">
          <p data-readiness-advice className="text-[13px] text-text">{r.advice}</p>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-dim">
            <label className="flex items-center gap-1.5">
              Sesión:
              <select aria-label="Sesión de hoy" value={plan} onChange={(e) => onSave({ plan: e.target.value as SessionPlan })}
                className="rounded-md border border-line bg-transparent px-2 py-0.5 text-[12px] text-text">
                {PLANS.map((p) => (
                  <option key={p} value={p}>{PLAN_LABELS[p]}{p === suggested_plan ? " (sugerida)" : ""}</option>
                ))}
              </select>
            </label>
            {plan === "express" && <span>Hazlos en circuito: una serie de cada uno seguido, descansa al terminar la ronda.</span>}
          </div>
        </div>
      )}
    </section>
  );
}
