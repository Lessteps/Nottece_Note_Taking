import { FolderOpen, Vault } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type NoteSettings, type SearchEngine } from "../../lib/bridge";
import { useVaultEmojis } from "../../lib/vaultEmoji";
import { isModuleAvailable, useApp } from "../../store/app";
import { useSettingsDialog, useVaultDialog } from "../../store/panelToggles";
import { GhostButton, inputBase } from "../common/forms";
import { Group, Row } from "./parts";

const fail = (e: unknown) => useApp.getState().toast("error", (e as Error).message);

/** A folder of the vault. It is saved when leaving the field, or with Enter. */
function FolderField({ label, value, onSave }: { label: string; value: string; onSave: (folder: string) => Promise<unknown> }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => { if (text.trim() !== value) void onSave(text).catch((e) => { setText(value); fail(e); }); };
  return (
    <input aria-label={label} className={`${inputBase} w-56 max-w-full`} value={text} onChange={(e) => setText(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} />
  );
}

export function GeneralSection() {
  const info = useApp((s) => s.info);
  const emoji = useVaultEmojis((s) => s.getEmoji)(info?.vault_path ?? "");
  const notesAvailable = isModuleAvailable("notas", info);
  const [notes, setNotes] = useState<NoteSettings | null>(null);
  const [engine, setEngine] = useState<SearchEngine | null>(null);
  const webAvailable = isModuleAvailable("web", info);
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (notesAvailable) api.noteSettings().then(setNotes).catch(fail);
    if (webAvailable) api.webSearchEngine().then(setEngine).catch(fail);
    api.stats().then((s) => setCount(s.notes)).catch(() => undefined);
  }, [webAvailable, notesAvailable]);
  const save = async (patch: Parameters<typeof api.noteSettingsSet>[0]) => setNotes(await api.noteSettingsSet(patch));

  return (
    <>
      <Group title="Tu vault">
        <div className="flex flex-wrap items-center gap-4 p-4">
          <span className="grid h-12 w-12 flex-none place-items-center rounded-xl border border-line bg-card text-2xl" aria-hidden="true">{emoji}</span>
          <div className="min-w-0 flex-1 basis-52">
            <div className="truncate text-[15px] font-semibold text-text">{info?.vault_name}</div>
            <div className="truncate font-mono text-[11.5px] text-dim" title={info?.vault_path}>{info?.vault_path}</div>
            {count !== null && <div className="mt-0.5 text-[12px] text-dim">{count === 1 ? "1 nota" : `${count} notas`}</div>}
          </div>
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => void api.revealPath("").catch(fail)}><FolderOpen size={14} /> Abrir carpeta</GhostButton>
            <GhostButton onClick={() => { useSettingsDialog.getState().set(false); useVaultDialog.getState().set(true); }}><Vault size={14} /> Cambiar de vault</GhostButton>
          </div>
        </div>
      </Group>
      {notesAvailable && notes && (
        <Group title="Notas">
          <Row label="Carpeta de las notas diarias" hint="Ahí se crea la nota de cada día.">
            <FolderField label="Carpeta de las notas diarias" value={notes.daily_folder} onSave={(daily_folder) => save({ daily_folder })} />
          </Row>
          <Row label="Carpeta de las plantillas" hint="Las notas de esta carpeta sirven de base para notas nuevas.">
            <FolderField label="Carpeta de las plantillas" value={notes.templates_folder} onSave={(templates_folder) => save({ templates_folder })} />
          </Row>
          <Row label="Plantilla de la nota diaria" hint={notes.templates.length ? undefined : "Todavía no hay notas en la carpeta de plantillas."}>
            <select aria-label="Plantilla de la nota diaria" className={`${inputBase} w-56 max-w-full`} value={notes.daily_template}
              onChange={(e) => void save({ daily_template: e.target.value }).catch(fail)}>
              <option value="">Sin plantilla</option>
              {notes.templates.map((t) => <option key={t.name} value={t.name}>{t.title}</option>)}
            </select>
          </Row>
        </Group>
      )}
      {webAvailable && engine && (
        <Group title="Navegador">
          <Row label="Buscador" hint="Lo usan la barra de direcciones y el asistente. Si Google le pide al asistente una prueba de robot, sigue en DuckDuckGo.">
            <select aria-label="Buscador" className={`${inputBase} w-56 max-w-full`} value={engine} onChange={(e) => void api.webSearchEngine(e.target.value as SearchEngine).then(setEngine).catch(fail)}>
              <option value="google">Google</option>
              <option value="duckduckgo">DuckDuckGo</option>
            </select>
          </Row>
        </Group>
      )}
    </>
  );
}
