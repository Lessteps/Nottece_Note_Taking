import { useState } from "react";
import { api } from "../../lib/bridge";
import { repositoryPreparationPrompt } from "../../lib/repositoryPreparationPrompt";

type Turn = { role: "user" | "assistant"; content: string };

export function RepositoryPreparation({ onPrepare }: { onPrepare: () => Promise<void> }) {
  const [mode, setMode] = useState<"manual" | "ai">("manual");
  const [aiMode, setAiMode] = useState<"prompt" | "agent">("prompt");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function consult() {
    const next: Turn[] = draft.trim() ? [...turns, { role: "user", content: draft.trim() }] : turns;
    setBusy(true);
    setStatus("");
    try {
      const { reply } = await api.mentorRepositoryConsult(next);
      setTurns([...next, { role: "assistant", content: reply }]);
      setDraft("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(repositoryPreparationPrompt);
      setStatus("Prompt copiado.");
    } catch {
      setStatus("Selecciona el texto del prompt y cópialo.");
    }
  }

  return <section aria-label="Preparación del repositorio" className="space-y-3">
    <div className="flex flex-wrap gap-3">
      <button type="button" aria-pressed={mode === "manual"} onClick={() => setMode("manual")}>Por mi cuenta</button>
      <button type="button" aria-pressed={mode === "ai"} onClick={() => setMode("ai")}>Con IA</button>
    </div>
    {mode === "ai" && <div className="space-y-2">
      <div className="flex flex-wrap gap-3">
        <button type="button" aria-pressed={aiMode === "prompt"} onClick={() => setAiMode("prompt")}>Prompt externo</button>
        <button type="button" aria-pressed={aiMode === "agent"} onClick={() => setAiMode("agent")}>Asistente de Nottece</button>
      </div>
      {aiMode === "prompt" ? <>
        <textarea aria-label="Prompt para preparar el repositorio" readOnly value={repositoryPreparationPrompt} rows={7} className="w-full rounded border border-line p-2" />
        <button type="button" onClick={() => void copyPrompt()}>Copiar prompt</button>
      </> : <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void consult(); }}>
        {turns.map((turn, i) => <p key={i} className="whitespace-pre-wrap text-sm"><strong>{turn.role === "user" ? "Tú" : "Nottece"}</strong> {turn.content}</p>)}
        {turns.length > 0 && <textarea aria-label="Respuesta al asistente" value={draft} onChange={(event) => setDraft(event.target.value)} rows={3} className="w-full rounded border border-line p-2" />}
        <button disabled={busy || (turns.length > 0 && !draft.trim())}>{busy ? "Consultando…" : turns.length ? "Responder" : "Empezar entrevista"}</button>
      </form>}
    </div>}
    {status && <p role="status">{status}</p>}
    <button type="button" onClick={() => void onPrepare()} className="rounded-lg bg-accent px-3 py-2 text-white">Seleccionar y preparar carpeta</button>
  </section>;
}
