import { History, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { PracticeHistory, PracticeHistoryAttempt } from "../../lib/types";
import { usePracticeHistory } from "../../store/practiceHistory";
import { useStudyVersion } from "../../store/studyVersion";

function label(attempt: PracticeHistoryAttempt): string {
  if (attempt.verdict === "ungraded") return "Sin calificar";
  if (attempt.solution_seen) return "Solución consultada";
  return attempt.score >= 75 ? "Aprobado" : "No aprobado";
}
function date(at: string): string {
  const value = new Date(at);
  return Number.isNaN(value.getTime()) ? at || "Fecha no disponible" : value.toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
}

export function PracticeHistoryPanel({ path }: { path: string }) {
  const version = useStudyVersion((state) => state.v);
  const [data, setData] = useState<PracticeHistory | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    setData(null); setError(""); setLoading(true);
    void api.practiceHistory(path).then((result) => { if (active) setData(result); }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, version, refresh]);
  return <aside aria-label="Historial de intentos" className="flex h-full w-[min(460px,80vw)] flex-none flex-col border-l border-line bg-panel">
    <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2.5"><History size={16} className="text-accent-text" aria-hidden /><h2 className="min-w-0 flex-1 text-sm font-semibold">Historial de intentos</h2><button type="button" aria-label="Actualizar historial" title="Actualizar historial" onClick={reload} className="rounded p-1 text-dim hover:bg-hover"><RefreshCw size={15} /></button><button type="button" aria-label="Cerrar historial" onClick={() => usePracticeHistory.getState().setOpen(false)} className="rounded p-1 text-dim hover:bg-hover"><X size={16} /></button></header>
    <div className="min-h-0 flex-1 overflow-auto p-4" aria-live="polite">
      {loading && <p className="text-sm text-dim">Cargando intentos…</p>}
      {error && <p role="alert" className="text-sm text-danger">No se pudo leer el historial: {error}</p>}
      {data && <><h3 className="break-words text-sm font-semibold">{data.title}</h3><p className="mt-1 text-xs text-dim">{data.attempts.length} intento{data.attempts.length === 1 ? "" : "s"} guardado{data.attempts.length === 1 ? "" : "s"} · Aprobado desde 75/100 sin consultar la solución.</p>
        {data.attempts.length === 0 ? <p className="mt-4 text-sm text-dim">Todavía no hay intentos calificados para este ejercicio.</p> : <ol className="mt-4 space-y-3">{data.attempts.map((attempt, index) => ({ attempt, index })).reverse().map(({ attempt, index }) => <li key={`${index}-${attempt.at}`}><details className="rounded-lg border border-line bg-card p-3 text-sm"><summary className="cursor-pointer font-medium"><span>Intento {index + 1} · {label(attempt)}</span><span className="ml-2 text-dim">{attempt.verdict !== "ungraded" ? `${attempt.score}/100` : ""}</span><span className="mt-1 block text-xs font-normal text-dim">{date(attempt.at)}</span></summary>
          {attempt.feedback && <p className="mt-3 whitespace-pre-wrap"><strong>Comentario:</strong> {attempt.feedback}</p>}
          {attempt.answer && <div className="mt-3"><strong>Tu respuesta</strong><pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded bg-surface p-2 text-xs">{attempt.answer}</pre></div>}
          {!!attempt.rubric?.length && <div className="mt-3"><strong>Rúbrica actual</strong><ul className="mt-1 space-y-1">{attempt.rubric.map((pass, i) => <li key={i}>{pass ? "Cumple" : "Por mejorar"}: {data.rubric[i] || `Criterio ${i + 1}`}</li>)}</ul></div>}
          {!!attempt.errors?.length && <div className="mt-3"><strong>Errores y correcciones</strong><ul className="mt-1 space-y-2">{attempt.errors.map((err, i) => <li key={i}><p>{err.description}</p>{err.evidence && <p className="text-dim">En tu respuesta: {err.evidence}</p>}{err.fix && <p className="text-dim">Cómo corregir: {err.fix}</p>}</li>)}</ul></div>}
          {attempt.next_step && <p className="mt-3"><strong>Siguiente paso:</strong> {attempt.next_step}</p>}
          {attempt.example && <div className="mt-3"><strong>Ejemplo de corrección</strong><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-surface p-2 text-xs">{attempt.example}</pre></div>}
          <p className="mt-3 text-xs text-dim">Tiempo registrado: {Math.floor((attempt.seconds || 0) / 60)} min {(attempt.seconds || 0) % 60} s{attempt.hints_used ? ` · Pistas: ${attempt.hints_used}` : ""}</p>
          {attempt.counted === false && <p className="mt-3 text-xs text-dim">Guardado en el historial; no cuenta para el progreso{attempt.no_count_reason ? `: ${attempt.no_count_reason}` : "."}</p>}
        </details></li>)}</ol>}
      </>}
    </div>
  </aside>;
}
