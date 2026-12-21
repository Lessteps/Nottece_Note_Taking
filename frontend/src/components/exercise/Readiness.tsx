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

function CheckInForm({ onSave, withFood }: { onSave: (c: { sleep_h: number; energy: number; soreness: number }) => void; withFood: boolean }) {
  const [sleep, setSleep] = useState(7);
  const [energy, setEnergy] = useState(0);
  const [soreness, setSoreness] = useState(0);
  return (
    <div data-checkin-form className="space-y-2">
      <p className="text-[12.5px] text-dim">
        ¿Cómo llegas hoy? Con esto, {withFood ? "tu comida de ayer, " : ""}tu calendario y tus últimos entrenamientos ajusto la sesión.
      </p>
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
        <CheckInForm withFood={readiness.sources?.nutrition !== false} onSave={(c) => {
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

const shortDay = (iso: string, today: string) => {
  if (iso === today) return "hoy";
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  const t = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)));
  if ((date.getTime() - t.getTime()) / 86_400_000 === 1) return "mañana";
  return ["el domingo", "el lunes", "el martes", "el miércoles", "el jueves", "el viernes", "el sábado"][date.getDay()]!;
};

/** "You missed Tuesday's session: move it to the nearest free hour?" One click, and it is undoable. */
export function MissedSessionBanner({ today, onMoved }: { today: string; onMoved: () => void }) {
  const fail = useFail();
  const [missed, setMissed] = useState<Awaited<ReturnType<typeof api.exMissed>>>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let alive = true;
    api.exMissed().then((m) => alive && setMissed(m)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [today]);
  if (!missed?.missed || hidden) return null;
  const { missed: m, slot } = missed;
  const names = m.names.slice(0, 3).join(", ") + (m.names.length > 3 ? ` y ${m.names.length - 3} más` : "");
  const move = () => {
    if (!slot) return;
    api.exReschedule(m.date, slot.date, slot.start).then(() => {
      setMissed(null);
      onMoved();
    }).catch(fail);
  };
  return (
    <section data-missed-session={m.date} className="flex flex-wrap items-center gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-[12.5px] text-text">
      <span className="min-w-0 flex-1">
        El {m.day} no entrenaste ({names}).{" "}
        {slot ? (
          <>Tu hueco libre más cercano: <b>{shortDay(slot.date, today)} a las {slot.start}</b>. Muévela ahí y tu racha sigue.</>
        ) : (
          <>No encuentro un hueco libre en los próximos días del calendario.</>
        )}
      </span>
      {slot && (
        <button type="button" data-missed-move onClick={move}
          className="rounded-md bg-sky-500/80 px-3 py-1 text-[12.5px] font-semibold text-white">
          Moverla ahí
        </button>
      )}
      <button type="button" onClick={() => setHidden(true)} className="text-[12px] text-dim hover:text-text">
        Ahora no
      </button>
    </section>
  );
}

/** On a day with a moved session: where it came from or went, with undo for the latter. */
export function MovedNote({ day, today, onUndone }: {
  day: { date: string; moved_from?: string | null; moved_to?: string | null };
  today: string;
  onUndone: () => void;
}) {
  const fail = useFail();
  if (day.moved_from) {
    return (
      <span data-moved-from className="rounded-full border border-sky-500/40 px-2 py-0.5 text-[11.5px] text-sky-300">
        Sesión movida del {day.moved_from.slice(8, 10)}/{day.moved_from.slice(5, 7)}
      </span>
    );
  }
  if (!day.moved_to) return null;
  return (
    <span data-moved-to className="flex items-center gap-1.5 rounded-full border border-sky-500/40 px-2 py-0.5 text-[11.5px] text-sky-300">
      Movida a {shortDay(day.moved_to, today)}
      <button type="button" className="underline hover:text-text"
        onClick={() => api.exRescheduleUndo(day.date).then(onUndone).catch(fail)}>
        Deshacer
      </button>
    </span>
  );
}

/** "What works for you": the sleep and protein that come with your records, from your own data. */
export function WhatWorks() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.exInsights>> | null>(null);
  useEffect(() => {
    let alive = true;
    api.exInsights().then((d) => alive && setData(d)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!data || !Array.isArray(data.insights)) return null;
  const { insights, headline, missing, training_days, records } = data;
  return (
    <section data-what-works className="rounded-2xl border border-sky-500/30 bg-card p-4">
      <div className="mb-1 text-[13px] font-semibold text-text">Lo que te funciona</div>
      <p className="mb-2 text-[11.5px] text-faint">
        De tus últimos 6 meses: {training_days} entrenamientos, {records} con récord. Sale solo de tus datos.
      </p>
      {headline ? (
        <>
          <p data-what-works-headline className="text-[14px] font-semibold text-sky-200">{headline}</p>
          <ul className="mt-2 space-y-1 text-[12.5px] text-dim">
            {insights.map((i) => <li key={i.factor}>{i.text}</li>)}
          </ul>
        </>
      ) : (
        <p data-what-works-empty className="text-[12.5px] text-dim">
          Todavía no se ve un patrón.
          {missing.sleep > 0 && ` Anota el chequeo de la mañana en ${missing.sleep} entrenamientos más para ver cómo te afecta el sueño.`}
          {missing.protein > 0 && ` Registra tu comida en Alimentación el día antes de ${missing.protein} entrenamientos más para ver cómo te afecta la proteína.`}
        </p>
      )}
    </section>
  );
}
