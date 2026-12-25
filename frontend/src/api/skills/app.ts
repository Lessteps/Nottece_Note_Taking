// The app itself, for the chat: its settings, its modules and its screens. What it can touch is listed here one by
// one. Never the keys of the AI, nor what the chat may see: those answers belong to the person.

import { ApiError } from "../../core/errors.js";
import { block, lines, numberOf, objectOf, pick, plain, requiredText, textOf, unknownAction, type AssistantSkill } from "../../core/assistantSkill.js";
import { CHANGED_LATER } from "../../core/changeSet.js";
import type { HostModule } from "../../core/desktopHost.js";
import { ZOOM_MAX, ZOOM_MIN, zoomPercent } from "../../core/zoomLevel.js";
import { SCREENS, SETTINGS_SECTIONS } from "../../lib/appPlaces.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { appApi } from "../modules/app.js";
import { notesExtrasApi } from "../modules/notes_extras.js";
import { loadReviewSettings, saveReviewSettings } from "../reviewSettings.js";

type Value = string | number | boolean;
type Undo = { settings: Record<string, { before: Value; after: Value }> } | { installed: string } | { uninstalled: string };

interface Setting {
  label: string;
  get: () => Value;
  set: (value: never) => void;
  /** What the model wrote, checked. */
  read: (value: unknown) => Value;
}

const yes = (label: string) => (value: unknown): boolean => {
  if (typeof value === "boolean") return value;
  throw new ApiError(`«${label}» solo puede ser true o false.`);
};
const shown = (value: Value): string => (value === true ? "Sí" : value === false ? "No" : value === "" ? "Ninguna" : String(value));

export function appSkill(app: AppState): AssistantSkill {
  const api = appApi(app);
  const notes = notesExtrasApi(app);
  const host = () => {
    if (!app.host) throw new ApiError("Eso solo se puede hacer en la app de escritorio.");
    return app.host;
  };
  const text = (label: string, max = 200) => (value: unknown): string => {
    if (typeof value !== "string") throw new ApiError(`«${label}» no es un texto.`);
    return textOf(value, max);
  };

  // Their order matters: choosing the folder of the templates forgets the template.
  const settings: Record<string, Setting> = {
    theme: {
      label: "Tema", get: () => (AppConfig.get_theme() === "light" ? "claro" : "oscuro"),
      set: (v: string) => void api.set_theme(v === "claro" ? "light" : "dark"),
      read: (v) => {
        const theme = plain(textOf(v));
        if (theme !== "claro" && theme !== "oscuro") throw new ApiError("El tema solo puede ser claro u oscuro.");
        return theme;
      },
    },
    size: {
      label: "Tamaño de la interfaz (%)", get: () => app.host?.size() ?? 100, set: (v: number) => void host().setSize(v),
      read: (v) => {
        host();
        return numberOf(v, "El tamaño", { min: zoomPercent(ZOOM_MIN), max: zoomPercent(ZOOM_MAX) }) ?? 100;
      },
    },
    reduce_motion: { label: "Reducir movimiento", get: () => AppConfig.get_rendering().reduceMotion, set: (v: boolean) => void api.set_rendering({ reduceMotion: v }), read: yes("Reducir movimiento") },
    lite_effects: { label: "Efectos ligeros", get: () => AppConfig.get_rendering().liteEffects, set: (v: boolean) => void api.set_rendering({ liteEffects: v }), read: yes("Efectos ligeros") },
    review_reminders: { label: "Avisar de los repasos", get: () => loadReviewSettings().enabled, set: (v: boolean) => void saveReviewSettings({ ...loadReviewSettings(), enabled: v }), read: yes("Avisar de los repasos") },
    review_hour: {
      label: "Avisar a partir de las", get: () => loadReviewSettings().hour, set: (v: number) => void saveReviewSettings({ ...loadReviewSettings(), hour: v }),
      read: (v) => {
        const hour = numberOf(v, "La hora", { max: 23 });
        if (hour === null || !Number.isInteger(hour)) throw new ApiError("La hora va de 0 a 23.");
        return hour;
      },
    },
    ...(app.notesProvider ? {
      daily_folder: { label: "Carpeta de las notas diarias", get: () => notes.note_settings().daily_folder, set: (v: string) => void notes.note_settings_set({ daily_folder: v }), read: text("Carpeta de las notas diarias") },
      templates_folder: { label: "Carpeta de las plantillas", get: () => notes.note_settings().templates_folder, set: (v: string) => void notes.note_settings_set({ templates_folder: v }), read: text("Carpeta de las plantillas") },
      daily_template: { label: "Plantilla de la nota diaria", get: () => notes.note_settings().daily_template, set: (v: string) => void notes.note_settings_set({ daily_template: v }), read: text("Plantilla de la nota diaria") },
    } : {}),
  };
  const put = (key: string, value: Value): void => settings[key]!.set(value as never);

  const modules = (): HostModule[] => app.host?.modules() ?? [];
  const STATUS: Record<HostModule["status"], string> = { included: "viene con la app", active: "instalado", missing: "sin instalar", outdated: "hay que actualizarlo", damaged: "dañado" };
  const moduleOf = (wanted: unknown): HostModule => {
    host();
    const found = pick(modules(), wanted, "módulo");
    if (found.status === "included") throw new ApiError(`${found.name} viene con esta versión de la app: no se instala ni se quita.`);
    return found;
  };

  return {
    id: "app",
    name: "Ajustes y módulos",
    sees: "Tus ajustes y qué módulos tienes. Nunca tus claves de IA.",
    fence: "app-action",
    // It writes outside the vault: each change knows how to go back.
    writes: [],
    context: () => [
      `Ajustes: ${Object.entries(settings).map(([key, s]) => `${key} (${s.label}): ${shown(s.get())}`).join("; ")}.`,
      modules().length ? `Módulos: ${modules().map((m) => `${m.name} [${m.id}], ${STATUS[m.status]}`).join("; ")}.` : "",
    ].filter(Boolean).join("\n"),
    guide: [
      "Cambiar ajustes, solo los que pida (\"theme\" es \"claro\" u \"oscuro\"; \"size\" es un porcentaje):",
      block("app-action", { action: "change_settings", changes: { theme: "oscuro", size: 120, reduce_motion: true, review_reminders: true, review_hour: 9 } }),
      "Instalar un módulo, o quitarlo si lo pide (sus datos se conservan):",
      block("app-action", { action: "install_module", module: "finanzas" }),
      block("app-action", { action: "uninstall_module", module: "finanzas" }),
      `Llevarlo a una pantalla (${Object.keys(SCREENS).join(", ")}), a una sección de Configuración (${Object.keys(SETTINGS_SECTIONS).join(", ")}) o a una nota:`,
      block("app-action", { action: "open", screen: "calendario" }),
      block("app-action", { action: "open", settings: "appearance" }),
      block("app-action", { action: "open", note: "Carpeta/Nota.md" }),
      "Las claves de la IA y lo que el chat puede ver solo se cambian en Configuración.",
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "change_settings": {
          const wanted = objectOf(p.changes);
          const unknown = Object.keys(wanted).find((k) => !Object.hasOwn(settings, k));
          if (unknown) throw new ApiError(`El ajuste «${unknown.slice(0, 40)}» no se puede cambiar desde el chat.`);
          const changes = Object.keys(settings).filter((k) => k in wanted)
            .map((key) => ({ key, label: settings[key]!.label, before: settings[key]!.get(), value: settings[key]!.read(wanted[key]) }))
            .filter((c) => c.before !== c.value);
          if (!changes.length) throw new ApiError("Ya está así.");
          return {
            title: "Cambiar ajustes",
            lines: changes.map((c): [string, string] => [c.label, `${shown(c.before)} → ${shown(c.value)}`]),
            run: (): Undo => {
              // Setting one can move another (the template goes with its folder): all of them are looked at.
              const all = Object.keys(settings);
              const before = Object.fromEntries(all.map((k) => [k, settings[k]!.get()]));
              try {
                for (const c of changes) put(c.key, c.value);
              } catch (e) {
                for (const k of all) if (settings[k]!.get() !== before[k]) put(k, before[k]!);
                throw e;
              }
              return { settings: Object.fromEntries(all.filter((k) => settings[k]!.get() !== before[k]).map((k) => [k, { before: before[k]!, after: settings[k]!.get() }])) };
            },
          };
        }
        case "install_module": {
          const m = moduleOf(p.module);
          if (m.status === "active") throw new ApiError(`${m.name} ya está instalado.`);
          return {
            title: m.status === "missing" ? "Instalar módulo" : "Actualizar módulo", lines: lines(["Módulo", m.name], ["De dónde", "Se descarga de la tienda oficial"]),
            run: async (): Promise<Undo> => {
              await host().install(m.id);
              return { installed: m.id };
            },
          };
        }
        case "uninstall_module": {
          const m = moduleOf(p.module);
          if (m.status === "missing") throw new ApiError(`${m.name} no está instalado.`);
          return {
            title: "Desinstalar módulo", danger: true, lines: lines(["Módulo", m.name], ["Sus datos", "Se conservan por si lo vuelves a instalar"]),
            run: async (): Promise<Undo> => {
              await host().uninstall(m.id);
              return { uninstalled: m.id };
            },
          };
        }
        case "open": {
          if (textOf(p.note)) {
            const rel = app.rel(app.resolve(requiredText(p.note, "Falta la nota.", 400)));
            return { title: "Abrir nota", lines: lines(["Nota", rel]), open: { note: rel } };
          }
          const place = (list: Record<string, string>, wanted: unknown, what: string): [string, string] => {
            const { id, name } = pick(Object.entries(list).map(([id, name]) => ({ id, name })), wanted, what);
            return [id, name];
          };
          if (textOf(p.settings)) {
            const [id, name] = place(SETTINGS_SECTIONS, p.settings, "sección de Configuración");
            return { title: "Abrir Configuración", lines: lines(["Sección", name]), open: { settings: id } };
          }
          const [id, name] = place(SCREENS, p.screen, "pantalla");
          if (modules().some((m) => m.id === id && m.status !== "active" && m.status !== "included")) throw new ApiError(`${name} no está instalado.`);
          return { title: "Abrir pantalla", lines: lines(["Pantalla", name]), open: { screen: id } };
        }
        default: return unknownAction(p.action);
      }
    },
    undo(done: Undo) {
      if ("installed" in done) return host().uninstall(done.installed);
      if ("uninstalled" in done) return host().install(done.uninstalled);
      const changed = Object.entries(done.settings).filter(([k]) => Object.hasOwn(settings, k));
      if (changed.some(([k, { after }]) => settings[k]!.get() !== after)) throw new ApiError(CHANGED_LATER);
      const order = Object.keys(settings);
      for (const [k, { before }] of changed.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))) put(k, before);
    },
  };
}
