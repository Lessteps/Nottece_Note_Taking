// Settings: one window for the whole app. Each section is its own file; this one has the list, the search and the frame.
import { Bell, Bot, ChevronRight, Gauge, GraduationCap, Info, Keyboard, LayoutGrid, Palette, ScrollText, ShieldCheck, Search, SlidersHorizontal, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { isModuleAvailable, useApp, type ModuleId } from "../../store/app";
import { useSettingsDialog, type SettingsSection } from "../../store/panelToggles";
import { inputBase } from "../common/forms";
import { cn, DialogBox, IconButton } from "../ui";
import { AboutSection } from "./AboutSection";
import { AiSection } from "./AiSection";
import { AppearanceSection } from "./AppearanceSection";
import { GeneralSection } from "./GeneralSection";
import { InstructionsSection } from "./InstructionsSection";
import { MentorSection } from "./MentorSection";
import { ModulesSection } from "./ModulesSection";
import { PerformanceSection } from "./PerformanceSection";
import { PermissionsSection } from "./PermissionsSection";
import { RemindersSection } from "./RemindersSection";
import { ShortcutsSection } from "./ShortcutsSection";

interface Section {
  id: SettingsSection;
  label: string;
  hint: string;
  Icon: LucideIcon;
  View: ComponentType;
  /** What the search finds: the exact title of a group or a row of the section. */
  settings: string[];
  /** Other words the user may look for the whole section with. */
  words?: string;
  /** Section it is a part of: the list shows it only when that one is unfolded. */
  parent?: SettingsSection;
  /** Only with this module. */
  module?: ModuleId;
}

/** The everyday ones first, the technical ones last. */
export const SECTIONS: Section[] = [
  { id: "general", label: "General", hint: "Tu vault y dónde se guardan las notas.", Icon: SlidersHorizontal, View: GeneralSection,
    settings: ["Tu vault", "Carpeta de las notas diarias", "Carpeta de las plantillas", "Plantilla de la nota diaria", "Buscador"], words: "bóveda navegador google duckduckgo internet" },
  { id: "appearance", label: "Apariencia", hint: "Cómo se ve la app.", Icon: Palette, View: AppearanceSection,
    settings: ["Tema", "Tamaño de la interfaz", "Reducir animaciones", "Reducir efectos visuales"], words: "oscuro claro zoom letra color" },
  { id: "ai", label: "Inteligencia artificial", hint: "El proveedor que usan todos los asistentes.", Icon: Bot, View: AiSection,
    settings: ["En tu equipo", "Conexión"], words: "ia proveedor modelo api key clave openai chatgpt codex anthropic claude deepseek gemini antigravity opencode ollama lm studio local temperatura tokens" },
  { id: "permissions", label: "Permisos", hint: "Qué puede ver y proponer el chat, y qué te pregunta siempre.", Icon: ShieldCheck, View: PermissionsSection, parent: "ai",
    settings: ["Qué puede hacer el chat", "Navegar solo", "Enviar la nota abierta", "Siempre te pregunta", "Nunca puede"], words: "ia privacidad seguridad módulos navegador contexto" },
  { id: "instructions", label: "Instrucciones", hint: "Lo que sigue la IA al crear tu material de estudio. Cada materia tiene las suyas.", Icon: ScrollText, View: InstructionsSection, parent: "ai",
    settings: ["Tus instrucciones", "Textos de la materia", "Pedir un cambio", "Versiones anteriores"], words: "ia skills prompt notas mapas práctica ejercicios temario" },
  { id: "reminders", label: "Avisos", hint: "Qué te recuerda la app y cuándo.", Icon: Bell, View: RemindersSection,
    settings: ["Repasos pendientes", "Avisar a partir de las", "Probar los avisos"], words: "notificaciones recordatorios" },
  { id: "shortcuts", label: "Atajos de teclado", hint: "Todo lo que puedes hacer sin el ratón.", Icon: Keyboard, View: ShortcutsSection,
    settings: ["En toda la app", "Paneles y tamaño", "Al escribir una nota", "Dibujo LaTeX"], words: "teclas" },
  { id: "modules", label: "Módulos", hint: "Lo que agregaste a la app.", Icon: LayoutGrid, View: ModulesSection,
    settings: ["Tienda"], words: "instalar desinstalar" },
  { id: "mentor", label: "Mentor", hint: "Opciones para revisar y probar tus planes.", Icon: GraduationCap, View: MentorSection, module: "mentor",
    settings: ["Modo editor de rutas", "Modo testing"] },
  { id: "performance", label: "Rendimiento", hint: "Solo si la app va lenta o se ve mal.", Icon: Gauge, View: PerformanceSection,
    settings: ["Quién dibuja la app", "Sistema de gráficos (ANGLE)"], words: "gpu hardware software lento parpadeo" },
  { id: "about", label: "Acerca de", hint: "Versión, actualizaciones y el proyecto.", Icon: Info, View: AboutSection,
    settings: ["Actualizaciones", "Código abierto", "Apoyar NoteVault"], words: "versión donar github" },
];

/** They are there only with the browser. */
const NEEDS: Array<[ModuleId, string[]]> = [
  ["web", ["Buscador", "Navegar solo"]],
  ["notas", ["Carpeta de las notas diarias", "Carpeta de las plantillas", "Plantilla de la nota diaria"]],
];

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The settings whose title has the text; a section whose name or other words have it, too. */
function find(sections: Section[], query: string): Array<{ section: Section; setting?: string }> {
  const q = plain(query.trim());
  return sections.flatMap((section) => [
    ...(plain(`${section.label} ${section.words ?? ""}`).includes(q) ? [{ section }] : []),
    ...section.settings.filter((s) => plain(s).includes(q)).map((setting) => ({ section, setting })),
  ]);
}

export function SettingsDialog() {
  const open = useSettingsDialog((s) => s.open);
  return open ? <SettingsWindow /> : null;
}

function SettingsWindow() {
  const { section: asked, show, set } = useSettingsDialog();
  const info = useApp((s) => s.info);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const missing = NEEDS.flatMap(([id, names]) => (isModuleAvailable(id, info) ? [] : names));
  const sections = SECTIONS.filter((s) => !s.module || isModuleAvailable(s.module, info))
    .map((s) => (missing.length ? { ...s, settings: s.settings.filter((name) => !missing.includes(name)) } : s));
  const current = sections.find((s) => s.id === asked) ?? sections[0]!;
  // What is being written in the AI form is not lost by looking at another section.
  const [aiOpened, setAiOpened] = useState(false);
  if (current.id === "ai" && !aiOpened) setAiOpened(true);
  const [unfolded, setUnfolded] = useState<SettingsSection | null>(null);
  if (current.parent && unfolded !== current.parent) setUnfolded(current.parent);
  const close = () => set(false);
  const go = (id: SettingsSection, setting: string | null = null) => { show(id); setFound(setting); setQuery(""); };

  /** Pressing a section with parts opens and unfolds it; pressing it again folds it. */
  const press = (id: SettingsSection, hasParts: boolean) => {
    if (hasParts) setUnfolded(id === current.id && unfolded === id ? null : id);
    go(id);
  };

  useEffect(() => {
    const box = page.current;
    box?.scrollTo?.({ top: 0 });
    if (!box || !found) return;
    // The row may come after its section has read what it needs.
    const mark = () => {
      const row = box.querySelector<HTMLElement>(`[data-setting="${CSS.escape(found)}"]`);
      if (!row) return false;
      row.dataset.found = "";
      row.scrollIntoView({ block: "center" });
      return true;
    };
    const watch = new MutationObserver(() => { if (mark()) watch.disconnect(); });
    if (!mark()) watch.observe(box, { childList: true, subtree: true });
    const off = setTimeout(() => setFound(null), 2500);
    return () => {
      watch.disconnect();
      clearTimeout(off);
      box.querySelector<HTMLElement>("[data-found]")?.removeAttribute("data-found");
    };
  }, [current.id, found]);

  const results = query.trim() ? find(sections, query) : null;
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/45 p-4" onMouseDown={close}>
      <DialogBox aria-label="Configuración" onEscape={close} onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[min(88vh,720px)] w-full max-w-[980px] flex-col overflow-hidden rounded-2xl border border-line-strong bg-card shadow-2xl sm:flex-row">
        <div className="flex max-h-[40%] flex-none flex-col gap-3 border-b border-line bg-panel p-3 sm:max-h-none sm:w-60 sm:border-b-0 sm:border-r">
          <div className="hidden px-2 pt-1 text-[15px] font-semibold text-text sm:block">Configuración</div>
          <label className="relative block">
            <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <input type="search" aria-label="Buscar en la configuración" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                const first = results?.[0];
                if (e.key === "Enter" && first) go(first.section.id, first.setting);
                if (e.key === "Escape" && query) { e.stopPropagation(); e.preventDefault(); setQuery(""); }
              }}
              className={`${inputBase} w-full pl-8`} />
          </label>
          <nav aria-label="Secciones de la configuración" className="flex min-h-0 gap-0.5 overflow-auto sm:flex-1 sm:flex-col">
            {results
              ? results.map(({ section, setting }) => (
                <button key={`${section.id}/${setting ?? ""}`} type="button" data-testid="settings-result" onClick={() => go(section.id, setting)}
                  className="flex-none rounded-lg px-2.5 py-1.5 text-left hover:bg-hover">
                  <span className="block text-[13px] text-text">{setting ?? section.label}</span>
                  {setting && <span className="block text-[11.5px] text-dim">{section.label}</span>}
                </button>
              ))
              : sections.filter((s) => !s.parent || s.parent === unfolded).map(({ id, label, Icon, parent }) => {
                const hasParts = sections.some((s) => s.parent === id);
                return (
                  <button key={id} type="button" aria-current={id === current.id ? "page" : undefined} aria-expanded={hasParts ? unfolded === id : undefined} onClick={() => press(id, hasParts)}
                    className={cn("flex min-h-9 flex-none items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors",
                      id === "performance" && "sm:mt-3", parent && "sm:ml-5", id === current.id ? "bg-accent-soft text-accent-text" : "text-dim hover:bg-hover hover:text-text")}>
                    <Icon size={16} strokeWidth={1.8} aria-hidden="true" className="flex-none" />{label}
                    {hasParts && <ChevronRight size={14} aria-hidden="true" className={cn("ml-auto flex-none transition-transform", unfolded === id && "rotate-90")} />}
                  </button>
                );
              })}
            {results?.length === 0 && <p className="px-2.5 py-2 text-[12.5px] text-dim">Nada coincide con «{query.trim()}».</p>}
          </nav>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex flex-none items-start gap-3 px-6 pb-3 pt-5">
            <div className="min-w-0 flex-1">
              <h2 className="text-[18px] font-semibold text-text">{current.label}</h2>
              <p className="text-[12.5px] text-dim">{current.hint}</p>
            </div>
            <IconButton title="Cerrar" onClick={close}><X size={16} /></IconButton>
          </header>
          <div ref={page} className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-1">
            {aiOpened && <div hidden={current.id !== "ai"} className="space-y-5"><AiSection /></div>}
            {current.id !== "ai" && <div key={current.id} className="space-y-5"><current.View /></div>}
          </div>
        </div>
      </DialogBox>
    </div>
  );
}
