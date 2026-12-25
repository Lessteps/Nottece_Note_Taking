// An idea turned into an epic with its stories by an AI: what it is asked and how its answer is read.
// Pure, so that it is the same with the AI of the app and with any other, by copying and pasting.

import { MAX_POINTS, POINTS } from "./projectSoftware";

export interface StoryIdea { title: string; who: string; want: string; so: string; points: number | null; priority: number; criteria: string[] }
export interface EpicIdea { title: string; goal: string; stories: StoryIdea[] }

const MAX_STORIES = 20;

export function epicPrompt(idea: string, project: { name: string; description: string }, epics: string[]): string {
  return [
    "Eres quien prepara el trabajo de un equipo de software. Convierte la idea en UNA épica con sus historias de usuario.",
    `Proyecto: ${project.name}${project.description.trim() ? `\n${project.description.trim().slice(0, 2000)}` : ""}`,
    ...(epics.length ? [`Épicas que ya tiene, para no repetirlas: ${epics.slice(0, 40).join("; ")}`] : []),
    `Idea:\n${idea.trim()}`,
    [
      "Reglas:",
      "- Entre 3 y 8 historias, en el orden en que conviene hacerlas. Cada una da algo útil por sí sola y se termina en pocos días.",
      `- "points" es el esfuerzo: ${POINTS.join(", ")}. "priority" va de 1 (baja) a 4 (urgente).`,
      "- De 2 a 5 criterios de aceptación por historia, que se puedan comprobar con un sí o un no.",
      "- No inventes datos del negocio: si algo falta, dilo en un criterio que empiece por «Por decidir:».",
      "- Escribe en el idioma de la idea. Responde SOLO con este JSON, sin nada más:",
    ].join("\n"),
    '{"title": "nombre corto de la épica", "goal": "qué se consigue y para quién, en una o dos frases", "stories": [{"title": "", "who": "quién", "want": "qué quiere", "so": "para qué", "points": 3, "priority": 2, "criteria": [""]}]}',
  ].join("\n\n");
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const whole = (v: unknown, max: number): number | null => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max ? (v as number) : null);

/** An answer of the AI, or an idea already read and changed by hand. Throws when there is nothing to create. */
export function readEpic(raw: unknown): EpicIdea {
  let found = raw;
  if (typeof raw === "string") {
    try {
      found = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    } catch {
      throw new Error("La respuesta no trae la épica en el formato pedido. Inténtalo de nuevo.");
    }
  }
  const epic = (found && typeof found === "object" ? found : {}) as Record<string, unknown>;
  const stories = (Array.isArray(epic.stories) ? epic.stories : []).filter((s) => s && typeof s === "object" && text(s.title, 200)).slice(0, MAX_STORIES).map((s): StoryIdea => ({
    title: text(s.title, 200), who: text(s.who, 200), want: text(s.want, 500), so: text(s.so, 500), points: whole(s.points, MAX_POINTS), priority: whole(s.priority, 4) ?? 2,
    criteria: (Array.isArray(s.criteria) ? s.criteria : []).map((c: unknown) => text(c, 300)).filter(Boolean).slice(0, 20),
  }));
  const title = text(epic.title, 200);
  if (!title) throw new Error("La épica necesita un título.");
  if (!stories.length) throw new Error("La épica necesita al menos una historia.");
  return { title, goal: text(epic.goal, 2000), stories };
}
