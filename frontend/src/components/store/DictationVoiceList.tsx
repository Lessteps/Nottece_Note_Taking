// The voice models of the dictation, on its page of the store: which there are, which one listens, and what each needs.

import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { DICTATION_VOICES, type DictationVoices } from "../../lib/dictationVoices";
import { DOWNLOAD_CANCELLED } from "../../lib/moduleCatalog";
import { moduleMessage } from "../../lib/moduleMessage";
import { Chip, GhostButton } from "../common/forms";
import { cn } from "../ui";
import { formatSize } from "./formatSize";

export function DictationVoiceList({ percent, model, onChange }: {
  /** How far a download is; null when there is none. */
  percent: number | null;
  /** The add-on as a whole. When it changes, so may the voices. */
  model: object;
  onChange: () => void;
}) {
  const [list, setList] = useState<DictationVoices | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const downloading = percent !== null;

  useEffect(() => {
    let live = true;
    api.dictationVoices().then((now) => { if (live) setList(now); }, (cause: unknown) => { if (live) setError(moduleMessage(cause)); });
    return () => { live = false; };
  }, [model, downloading]);

  const run = async (action: () => Promise<DictationVoices>) => {
    setBusy(true);
    setError("");
    try {
      setList(await action());
    } catch (cause) {
      const text = moduleMessage(cause);
      if (text !== DOWNLOAD_CANCELLED) setError(text);
    } finally {
      setBusy(false);
      onChange();
    }
  };

  if (!list) return error ? <p role="alert" className="text-[13px] text-warn">{error}</p> : null;
  const installed = list.voices.filter((v) => v.status !== "missing").length;
  const off = busy || downloading;
  return (
    <section aria-label="Modelos de voz" className="max-w-3xl">
      <h2 className="text-[14px] font-semibold text-text">Modelos de voz</h2>
      <p className="mt-1 text-[13px] text-dim">Descarga el que mejor le vaya a tu equipo. Puedes tener varios y cambiar cuando quieras.</p>
      <ul className="mt-3 space-y-2">
        {list.voices.map(({ id, status, byteLength, inUse }) => {
          const { name, languages, description, recommended } = DICTATION_VOICES.find((v) => v.id === id)!;
          const arriving = downloading && list.downloading === id;
          return (
            <li key={id} aria-label={name} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-surface p-3", inUse ? "border-accent" : "border-line")}>
              <div className="min-w-0 flex-1 basis-72">
                <h3 className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-text">
                  {name}
                  {recommended && <Chip>Recomendado</Chip>}
                  {inUse && status === "active" && <span role="status" className="text-xs font-normal text-mint">En uso</span>}
                </h3>
                <p className="mt-0.5 text-xs text-dim">{languages} · {formatSize(byteLength)}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-dim">{description}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {arriving && <span className="text-[13px] text-dim">Descargando… {percent}%</span>}
                {status === "active" && !inUse && <GhostButton disabled={off} aria-label={`Usar ${name}`} onClick={() => void run(() => api.dictationVoiceUse(id))}>Usar</GhostButton>}
                {status !== "active" && !arriving && (
                  <GhostButton disabled={off} aria-label={`Descargar ${name}`} onClick={() => void run(() => api.dictationVoiceDownload(id))}>
                    {status === "missing" ? "Descargar" : "Descargar de nuevo"}
                  </GhostButton>
                )}
                {status !== "missing" && installed > 1 && (
                  <GhostButton disabled={off} aria-label={`Eliminar ${name}`} onClick={() => void run(() => api.dictationVoiceRemove(id))}>Eliminar</GhostButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-2 text-[13px] text-warn">{error}</p>}
    </section>
  );
}
