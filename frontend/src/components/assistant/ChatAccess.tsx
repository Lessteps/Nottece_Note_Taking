// What the chat may see. Nothing of a module travels to the AI until the person allows it: the general chat asks
// once for each module, and Settings changes the answer.

import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { ChatSkill } from "../../lib/chatActions";
import { useApp } from "../../store/app";
import { useSettingsDialog } from "../../store/panelToggles";
import { Group, Row, Switch } from "../settings/parts";

interface Access {
  skills: ChatSkill[];
  local: boolean;
  provider: string;
}

function useAccess(reloadOn?: unknown): { access: Access | null; save: (next: Record<string, boolean>) => Promise<void> } {
  const [access, setAccess] = useState<Access | null>(null);
  const info = useApp((s) => s.info);
  const toast = useApp((s) => s.toast);
  const load = useCallback(async () => {
    try {
      const next = await api.chatSkills();
      if (Array.isArray(next?.skills)) setAccess(next);
    } catch {
      /* without an answer nothing is shared, so there is nothing to ask */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, info, reloadOn]);
  const save = async (next: Record<string, boolean>) => {
    try {
      await api.chatSkillsSave(next);
      await load();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  return { access, save };
}

const whereItGoes = ({ local, provider }: Access): string =>
  local ? "Tu IA funciona en este equipo: nada sale de él." : `Lo que permitas se envía a ${provider} con cada pregunta.`;

const names = (list: ChatSkill[]): string => new Intl.ListFormat("es", { type: "conjunction" }).format(list.map((s) => s.name));

const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** Asks in the general chat about the modules that have no answer yet: all of them at first, then each new one. */
export function ChatAccessStrip() {
  const settingsOpen = useSettingsDialog((s) => s.open);
  const { access, save } = useAccess(settingsOpen);
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const undecided = access?.skills.filter((s) => s.allowed === null) ?? [];
  if (!access || !undecided.length) return null;

  const answer = (allowed: (s: ChatSkill) => boolean) => {
    setChoosing(false);
    void save(Object.fromEntries(undecided.map((s) => [s.id, allowed(s)])));
  };
  const small = "rounded-lg border border-line px-2.5 py-1 text-[12px] text-dim hover:text-text";
  return (
    <section aria-label="Permiso del chat" data-testid="chat-access" className="flex-none border-t border-line px-3 py-2.5">
      <p className="flex gap-2 text-[12px] leading-relaxed text-text">
        <ShieldCheck size={14} className="mt-0.5 flex-none text-accent-text" />
        <span>
          ¿Puede el chat ver y proponer cambios en {names(undecided)}? <span className="text-dim">{whereItGoes(access)}</span>
          {undecided.filter((s) => s.sees).map((s) => <span key={s.id} className="block text-dim">{s.name}: {lower(s.sees!)}</span>)}
        </span>
      </p>
      {choosing && (
        <div className="mt-2 grid max-h-44 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto">
          {undecided.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-[12px] text-text">
              <input type="checkbox" checked={picked[s.id] ?? false} onChange={(e) => setPicked({ ...picked, [s.id]: e.target.checked })} /> {s.name}
            </label>
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {choosing ? (
          <button type="button" onClick={() => answer((s) => picked[s.id] ?? false)} className="rounded-lg bg-accent px-3 py-1 text-[12px] font-semibold text-white hover:bg-accent-strong">Guardar</button>
        ) : (
          <>
            <button type="button" onClick={() => answer(() => true)} className="rounded-lg bg-accent px-3 py-1 text-[12px] font-semibold text-white hover:bg-accent-strong">
              {undecided.length > 1 ? "Permitir todo" : "Permitir"}
            </button>
            {undecided.length > 1 && <button type="button" onClick={() => setChoosing(true)} className={small}>Elegir</button>}
          </>
        )}
        <button type="button" onClick={() => answer(() => false)} className={small}>Ahora no</button>
      </div>
    </section>
  );
}

/** The same answers, in Settings. `provider` is read again when it changes. */
export function ChatAccessGroup({ reloadOn }: { reloadOn?: unknown }) {
  const { access, save } = useAccess(reloadOn);
  if (!access) return null;
  return (
    <Group title="Qué puede ver el chat">
      <p className="px-4 py-3 text-[12px] leading-relaxed text-dim">
        {whereItGoes(access)} Cada cambio que proponga lo confirmas tú. El asistente propio de un módulo siempre conoce el suyo.
      </p>
      {access.skills.map((s) => (
        <Row key={s.id} label={s.name} hint={s.sees}>
          <Switch label={`El chat puede ver ${s.name}`} checked={s.allowed === true} onChange={(on) => void save({ [s.id]: on })} />
        </Row>
      ))}
    </Group>
  );
}
