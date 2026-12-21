// The workout as a session: start it, see the clock and what it adds up to, finish it and get the
// summary (duration, sets, volume, records). `SessionPanel` lives in Vista general for the open
// day; `SessionHistory` lists the year's sessions in Progreso.

import { useEffect, useState } from "react";
import { Play, Square, Trophy, X } from "lucide-react";
import { api } from "../../lib/bridge";
import type { WorkoutSession, WorkoutSessionState, WorkoutSummary } from "../../lib/exerciseTypes";
import { fmtClock } from "../../lib/practiceTimer";
import { ORANGE, useFail } from "./parts";
import { recordDetail } from "../../lib/exerciseProgression";
import { WorkoutImport } from "./WorkoutImport";
import { RoutinePicker } from "./Routines";

const kg = (n: number) => `${n.toLocaleString("es", { maximumFractionDigits: 1 })} kg`;

export function formatDuration(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[5.5rem]">
      <div className="text-[11px] uppercase tracking-[0.12em] text-faint">{label}</div>
      <div className="font-mono text-[15px] font-semibold text-text">{value}</div>
    </div>
  );
}

function Records({ summary }: { summary: WorkoutSummary }) {
  if (summary.records.length === 0) return null;
  return (
    <ul data-session-records className="space-y-1">
      {summary.records.map((r) => (
        <li key={r.id} className="flex items-center gap-2 text-[12.5px] text-text">
          <Trophy size={13} className="text-amber-400" />
          <span className="font-semibold">{r.name}</span>
          <span className="font-mono text-dim">
            {kg(r.weight)} × {r.reps}
          </span>
          <span className="text-faint">· {recordDetail(r)}</span>
        </li>
      ))}
    </ul>
  );
}

function SummaryStats({ summary }: { summary: WorkoutSummary }) {
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-2">
      <Stat label="Duración" value={formatDuration(summary.duration_min)} />
      <Stat label="Ejercicios" value={String(summary.exercises)} />
      <Stat label="Series" value={String(summary.sets)} />
      <Stat label="Volumen" value={kg(summary.volume)} />
      <Stat label="Récords" value={String(summary.records.length)} />
      {(summary.cardio_min ?? 0) > 0 && <Stat label="Cardio" value={`${summary.cardio_min} min`} />}
      {(summary.cardio_km ?? 0) > 0 && <Stat label="Distancia" value={`${summary.cardio_km} km`} />}
    </div>
  );
}

/** Seconds since an ISO timestamp, ticking every second while mounted. */
function useElapsed(start: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!start) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [start]);
  return start ? Math.max(0, Math.floor((now - Date.parse(start)) / 1000)) : 0;
}

export function SessionPanel({ date, isToday, version, onChanged }: {
  date: string;
  isToday: boolean;
  version: number;
  /** After starting (a routine changes the day's list) or discarding. */
  onChanged?: () => void;
}) {
  const fail = useFail();
  const [state, setState] = useState<WorkoutSessionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [routine, setRoutine] = useState("");
  useEffect(() => {
    let alive = true;
    api.exSession(date).then((s) => alive && setState(s)).catch(fail);
    return () => {
      alive = false;
    };
    // `version` changes after every save in the day, so the running totals follow the sets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, version]);
  const session: WorkoutSession | null = state?.session ?? null;
  const open = Boolean(session && !session.end);
  const elapsed = useElapsed(open ? session!.start : null);

  const run = (fn: () => Promise<WorkoutSessionState | { ok: boolean }>) => {
    setBusy(true);
    fn()
      .then((r) => ("summary" in r ? setState(r) : api.exSession(date).then(setState)))
      .then(() => onChanged?.())
      .catch(fail)
      .finally(() => setBusy(false));
  };

  // A malformed answer hides the panel instead of taking the whole screen down.
  if (!state?.summary) return null;
  const { summary } = state;

  if (!session) {
    if (isToday) {
      return (
        <section data-session-panel="idle" className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3">
          <div className="min-w-0 flex-1 text-[12.5px] text-dim">
            Empieza el entrenamiento para medir la duración y ver el resumen al terminar.
          </div>
          <RoutinePicker value={routine} onChange={setRoutine} />
          <button
            type="button"
            data-session-start
            disabled={busy}
            onClick={() => run(() => (routine ? api.exSessionStart(routine) : api.exSessionStart()))}
            className="flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold text-black"
            style={{ background: ORANGE }}
          >
            <Play size={14} className="fill-current" /> Empezar entrenamiento
          </button>
        </section>
      );
    }
    // A past day logged without a session still shows what it added up to.
    if (summary.sets === 0) return null;
    return (
      <section data-session-panel="logged" className="space-y-2 rounded-2xl border border-line bg-card px-4 py-3">
        <div className="text-[13px] font-semibold text-text">Lo que sumó el día</div>
        <SummaryStats summary={summary} />
        <Records summary={summary} />
      </section>
    );
  }

  if (open) {
    return (
      <section
        data-session-panel="open"
        className="flex flex-wrap items-center gap-4 rounded-2xl border px-4 py-3"
        style={{ borderColor: `color-mix(in srgb, ${ORANGE} 45%, transparent)`, background: `color-mix(in srgb, ${ORANGE} 8%, transparent)` }}
      >
        <div>
          <div className="text-[11px] uppercase tracking-[0.12em] text-faint">Entrenando</div>
          <div data-session-clock className="font-mono text-[22px] font-bold text-text">{fmtClock(elapsed)}</div>
        </div>
        <Stat label="Series" value={String(summary.sets)} />
        <Stat label="Volumen" value={kg(summary.volume)} />
        <Stat label="Récords" value={String(summary.records.length)} />
        <span className="flex-1" />
        <button
          type="button"
          data-session-discard
          disabled={busy}
          onClick={() => run(api.exSessionDiscard)}
          title="Descartar la sesión (las series anotadas se quedan)"
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] text-faint hover:bg-hover hover:text-text"
        >
          <X size={13} /> Descartar
        </button>
        <button
          type="button"
          data-session-finish
          disabled={busy}
          onClick={() => run(api.exSessionFinish)}
          className="flex items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-[13px] font-semibold text-text hover:bg-hover"
        >
          <Square size={13} className="fill-current" /> Terminar
        </button>
      </section>
    );
  }

  return (
    <section data-session-panel="finished" className="space-y-3 rounded-2xl border border-line bg-card px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-semibold text-text">Entrenamiento terminado ✓</span>
        <span className="flex-1" />
        {isToday && (
          <button
            type="button"
            data-session-resume
            disabled={busy}
            onClick={() => run(api.exSessionStart)}
            className="rounded-lg px-2 py-1 text-[12px] text-dim hover:bg-hover hover:text-text"
          >
            Reanudar
          </button>
        )}
      </div>
      <SummaryStats summary={summary} />
      <Records summary={summary} />
    </section>
  );
}

/** A heads-up in Vista general when a whole lighter week is due; nothing otherwise. */
export function DeloadWeekBanner() {
  const [state, setState] = useState<{ due: boolean; streak: number } | null>(null);
  useEffect(() => {
    let alive = true;
    api.exDeloadWeek().then((s) => alive && setState(s)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!state?.due) return null;
  return (
    <section data-deload-week className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-200">
      <b className="text-amber-400">Semana de descarga recomendada.</b> Llevas {state.streak} semanas seguidas entrenando fuerte sin
      ninguna más ligera. Esta semana baja a ~60 % del volumen (menos series) y cargas al ~90 %: recuperas y vuelves más fuerte.
    </section>
  );
}

export function SessionHistory() {
  const fail = useFail();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.exSessions>> | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    api.exSessions().then(setRows).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  if (!rows) return null;
  return (
    <section data-session-history className="rounded-2xl border border-line bg-card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-text">Entrenamientos del año</span>
        <WorkoutImport onImported={() => setVersion((v) => v + 1)} />
      </div>
      {rows.length === 0 ? (
        <p className="text-[12.5px] text-faint">Todavía no hay sesiones: empieza una desde Vista general.</p>
      ) : (
        <table className="w-full text-[12.5px]">
          <thead className="text-left text-[11px] uppercase tracking-[0.1em] text-faint">
            <tr>
              <th className="py-1 font-normal">Fecha</th>
              <th className="font-normal">Duración</th>
              <th className="font-normal">Ejercicios</th>
              <th className="font-normal">Series</th>
              <th className="font-normal">Volumen</th>
              <th className="font-normal">Récords</th>
            </tr>
          </thead>
          <tbody className="font-mono text-dim">
            {rows.map((r) => (
              <tr key={r.date} data-session-row={r.date} className="border-t border-line">
                <td className="py-1.5 text-text">{r.date}</td>
                <td>{r.end ? formatDuration(r.summary.duration_min) : "en curso"}</td>
                <td>{r.summary.exercises}</td>
                <td>{r.summary.sets}</td>
                <td>{kg(r.summary.volume)}</td>
                <td>{r.summary.records.length > 0 ? `🏆 ${r.summary.records.length}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
