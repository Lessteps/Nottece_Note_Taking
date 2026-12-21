// Sets, rep range and rest as numbers, written back as the stored text ("4×8-12", "1:30").
// Used by the exercise form and by the Library's quick form, so both write the same shape and
// every reader (timer, rest bar, schedule, volume) understands it. Text written elsewhere that
// cannot be read is kept as it is and flagged, instead of being silently read as a default.

import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_REST_SECONDS,
  DEFAULT_SETS,
  formatRest,
  formatSeries,
  parseRest,
  parseSeries,
} from "../../lib/exercisePrescription";
import { input } from "../common/forms";
import { cn } from "../ui";

interface Drafts {
  timed: boolean;
  sets: string;
  repsMin: string;
  repsMax: string;
  minutes: string;
}

const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

function seriesDrafts(text: string): Drafts {
  const p = parseSeries(text);
  return {
    timed: Boolean(p?.minutes),
    sets: p && !p.minutes ? str(p.sets) : "",
    repsMin: str(p?.repsMin),
    repsMax: str(p?.repsMax),
    minutes: str(p?.minutes),
  };
}

const whole = (raw: string): number | null => {
  const n = Number(raw.trim().replace(",", "."));
  return raw.trim() !== "" && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

function seriesText(d: Drafts): string {
  if (d.timed) {
    const m = whole(d.minutes);
    return m ? `${m} min` : "";
  }
  const sets = whole(d.sets);
  if (!sets) return "";
  return formatSeries(Math.min(sets, 20), whole(d.repsMin), whole(d.repsMax));
}

export function PrescriptionFields({
  seriesReps,
  rest,
  onChange,
}: {
  seriesReps: string;
  rest: string;
  onChange: (patch: { series_reps?: string; rest?: string }) => void;
}) {
  const [drafts, setDrafts] = useState<Drafts>(() => seriesDrafts(seriesReps));
  const [restDraft, setRestDraft] = useState(() => str(parseRest(rest)));
  // What this component last wrote: a different incoming value came from outside (a library
  // pick, another exercise) and replaces the drafts; our own echo does not.
  const emitted = useRef({ series: seriesReps, rest });
  useEffect(() => {
    if (seriesReps === emitted.current.series) return;
    emitted.current.series = seriesReps;
    setDrafts(seriesDrafts(seriesReps));
  }, [seriesReps]);
  useEffect(() => {
    if (rest === emitted.current.rest) return;
    emitted.current.rest = rest;
    setRestDraft(str(parseRest(rest)));
  }, [rest]);

  const editSeries = (patch: Partial<Drafts>) => {
    const next = { ...drafts, ...patch };
    setDrafts(next);
    const text = seriesText(next);
    emitted.current.series = text;
    onChange({ series_reps: text });
  };
  const editRest = (raw: string) => {
    setRestDraft(raw);
    const secs = whole(raw);
    const text = secs ? formatRest(secs) : "";
    emitted.current.rest = text;
    onChange({ rest: text });
  };

  const seriesUnreadable = seriesReps.trim() !== "" && parseSeries(seriesReps) === null;
  const restUnreadable = rest.trim() !== "" && rest.trim() !== "—" && parseRest(rest) === null;
  const box = cn(input, "text-right");

  return (
    <div data-prescription className="space-y-2">
      <label className="flex items-center gap-1.5 text-[11.5px] text-dim">
        <input
          type="checkbox"
          data-prescription-timed
          checked={drafts.timed}
          onChange={(e) => editSeries({ timed: e.target.checked })}
        />
        Por tiempo (cardio, estiramientos)
      </label>
      <div className="grid grid-cols-4 gap-2">
        {drafts.timed ? (
          <label className="col-span-3 block">
            <span className="mb-1 block text-[11.5px] text-faint">Minutos</span>
            <input aria-label="Minutos" inputMode="numeric" className={box} placeholder="20" value={drafts.minutes}
              onChange={(e) => editSeries({ minutes: e.target.value })} />
          </label>
        ) : (
          <>
            <label className="block">
              <span className="mb-1 block text-[11.5px] text-faint">Series</span>
              <input aria-label="Series" inputMode="numeric" className={box} placeholder={String(DEFAULT_SETS)} value={drafts.sets}
                onChange={(e) => editSeries({ sets: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11.5px] text-faint">Reps mín.</span>
              <input aria-label="Reps mínimas" inputMode="numeric" className={box} placeholder="8" value={drafts.repsMin}
                onChange={(e) => editSeries({ repsMin: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11.5px] text-faint">Reps máx.</span>
              <input aria-label="Reps máximas" inputMode="numeric" className={box} placeholder="12" value={drafts.repsMax}
                onChange={(e) => editSeries({ repsMax: e.target.value })} />
            </label>
          </>
        )}
        <label className="block">
          <span className="mb-1 block text-[11.5px] text-faint">Descanso (s)</span>
          <input aria-label="Descanso" inputMode="numeric" className={box} placeholder={String(DEFAULT_REST_SECONDS)} value={restDraft}
            onChange={(e) => editRest(e.target.value)} />
        </label>
      </div>
      {seriesUnreadable && (
        <p data-prescription-warning className="text-[11.5px] text-amber-400">
          No se entiende «{seriesReps}»: el temporizador asume {DEFAULT_SETS} series. Completa los campos para fijarlo.
        </p>
      )}
      {restUnreadable && (
        <p data-prescription-warning className="text-[11.5px] text-amber-400">
          No se entiende el descanso «{rest}»: se usan {DEFAULT_REST_SECONDS} s. Escribe los segundos para fijarlo.
        </p>
      )}
    </div>
  );
}
