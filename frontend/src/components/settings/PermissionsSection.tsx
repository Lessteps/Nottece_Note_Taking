import { ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { ChatPermission, ChatSkill } from "../../lib/chatActions";
import { isModuleAvailable, useApp } from "../../store/app";
import { useAccess, whereItGoes } from "../assistant/ChatAccess";
import { Choice, Group, Row, Switch } from "./parts";

const LEVELS = [{ id: "nothing", label: "Nada" }, { id: "see", label: "Solo ver" }, { id: "change", label: "Ver y proponer" }] as const;
type Level = (typeof LEVELS)[number]["id"];
const levelOf = (allowed: ChatSkill["allowed"]): Level => (allowed === true ? "change" : allowed === "see" ? "see" : "nothing");
const PERMISSION: Record<Level, ChatPermission> = { nothing: false, see: "see", change: true };

/** What the chat may see and propose. No level saves anything by itself: each change is still a card. */
export function PermissionsSection() {
  const { access, save } = useAccess();
  const toast = useApp((s) => s.toast);
  const [alone, setAlone] = useState<boolean | null>(null);
  const [note, setNote] = useState<boolean | null>(null);
  useEffect(() => {
    const fail = (e: unknown) => toast("error", (e as Error).message);
    api.chatBrowseAlone().then(setAlone).catch(fail);
    api.aiSettings().then((r) => setNote(r.config.include_note)).catch(fail);
  }, [toast]);
  const change = async <T,>(saved: Promise<T>, show: (value: T) => void) => {
    try {
      show(await saved);
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const webAvailable = useApp((s) => isModuleAvailable("web", s.info));
  if (!access) return null;
  return (
    <>
      <p className="flex gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-[12.5px] leading-relaxed text-text">
        <ShieldCheck size={16} aria-hidden="true" className="mt-0.5 flex-none text-accent-text" />
        <span>{whereItGoes(access)} <span className="text-dim">El asistente propio de un módulo siempre conoce el suyo.</span></span>
      </p>
      <Group title="Qué puede hacer el chat">
        {access.skills.map((s) => (
          <Row key={s.id} label={s.name} hint={s.sees}>
            <Choice label={s.name} options={LEVELS} value={levelOf(s.allowed)} onChange={(level) => void save({ [s.id]: PERMISSION[level] })} />
          </Row>
        ))}
      </Group>
      <Group title="Mientras responde">
        {alone !== null && webAvailable && (
          <Row label="Navegar solo" hint="Buscar en internet, entrar en los resultados y leerlos hasta contestarte, con un permiso para toda la tarea. Necesita «Ver y proponer» en Navegador.">
            <Choice label="Navegar solo" options={[{ id: "ask", label: "Preguntar en cada tarea" }, { id: "never", label: "Nunca" }]} value={alone ? "ask" : "never"}
              onChange={(v) => void change(api.chatBrowseAlone(v === "ask"), setAlone)} />
          </Row>
        )}
        {note !== null && (
          <Row label="Enviar la nota abierta" hint="El chat recibe con cada pregunta la nota que tienes en pantalla, aunque no pueda ver las demás.">
            <Switch label="Enviar la nota abierta" checked={note} onChange={(on) => void change(api.aiSettingsSave({ include_note: on }), (now) => setNote(now.include_note))} />
          </Row>
        )}
      </Group>
      <Group title="Siempre te pregunta">
        <Row label="Guardar, cambiar o borrar algo" hint="Cada cambio es una tarjeta que aceptas o descartas." />
        <Row label="Pulsar botones y enviar formularios" hint="La tarjeta muestra a dónde va y todo lo que va a escribir." />
      </Group>
      <Group title="Nunca puede">
        <Row label="Ver tus claves de IA ni cambiar estos permisos" />
        <Row label="Escribir contraseñas, tarjetas o códigos en una página" hint="Eso lo escribes siempre tú." />
      </Group>
    </>
  );
}
