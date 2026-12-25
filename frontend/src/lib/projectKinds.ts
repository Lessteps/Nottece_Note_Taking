// The templates a new project can start from: its columns, its rhythm, its own types and fields, its rules and some first tasks.
// Pure: the interface shows them and the API creates the tasks.

import { addDays } from "./habits";
import { RAISE } from "./projectRules";
import type { OwnField, OwnType, ProjectRule } from "./types";

export interface KindTask {
  title: string;
  priority?: 1 | 2 | 3 | 4;
  /** One of every project, or one of the types of the template. */
  type?: string;
  /** The place in this list of the one that holds it. */
  within?: number;
  /** Days before the delivery of the project. */
  before?: number;
}

export interface ProjectKind {
  id: string;
  name: string;
  /** The first one is the one it starts with; the rest are suggested. */
  icons: string[];
  colour: string;
  hint: string;
  /** An example of a name and of a goal. */
  example: [name: string, goal: string];
  /** The last one is the column of what is done. */
  columns: string[];
  /** Weeks of each cycle; 0 = without cycles. */
  cycleWeeks: 0 | 1 | 2 | 4;
  /** What it works with; without it, as any project. */
  mode?: "software";
  types: OwnType[];
  fields: Array<Omit<OwnField, "id">>;
  rules: Array<Omit<ProjectRule, "id">>;
  tasks: KindTask[];
}

const RAISE_OVERDUE: Omit<ProjectRule, "id"> = { when: "overdue", of: "", then: "priority", to: RAISE };
const closeGroup = (done: string): Omit<ProjectRule, "id"> => ({ when: "group", of: "", then: "status", to: done });
const text = (name: string, card = false): Omit<OwnField, "id"> => ({ name, kind: "text", options: [], card });
const number = (name: string, card = false): Omit<OwnField, "id"> => ({ name, kind: "number", options: [], card });
const list = (name: string, options: string[], card = true): Omit<OwnField, "id"> => ({ name, kind: "list", options, card });

export const PROJECT_KINDS: readonly ProjectKind[] = [
  {
    id: "software", name: "Software", icons: ["💻", "🚀", "📱", "🛒", "🧩", "🤖"], colour: "#2383e2",
    hint: "Construir un producto con épicas, historias, versiones y ciclos.",
    example: ["Tienda en línea", "Que cualquiera compre en menos de dos minutos"],
    columns: ["Por hacer", "En curso", "En revisión", "Hecho"], cycleWeeks: 2, mode: "software",
    types: [{ name: "Investigación", icon: "🔎", colour: "#38bdf8" }, { name: "Deuda técnica", icon: "🧹", colour: "#a78bfa" }],
    fields: [list("Entorno", ["Desarrollo", "Pruebas", "Producción"], false)],
    rules: [closeGroup("Hecho"), { when: "subtasks", of: "", then: "status", to: "En revisión" }, { when: "created", of: "Error", then: "label", to: "por revisar" }, RAISE_OVERDUE],
    tasks: [
      { title: "Primera versión", type: "Submeta", priority: 3 },
      { title: "Describir qué problema resuelve y para quién", priority: 3, within: 0, before: 40 },
      { title: "Elegir las herramientas y preparar el entorno", type: "Investigación", within: 0, before: 35 },
      { title: "La función principal, de principio a fin", type: "Historia", priority: 3, within: 0, before: 14 },
      { title: "Entrar por primera vez y entender qué hacer", type: "Historia", within: 0, before: 7 },
      { title: "Probarla con alguien y anotar lo que falla", within: 0, before: 3 },
    ],
  },
  {
    id: "marketing", name: "Marketing", icons: ["📣", "🎯", "✍️", "📰", "🎬", "📈"], colour: "#fb7185",
    hint: "Campañas y contenido, de la idea a la publicación.",
    example: ["Campaña de verano", "Llegar a mil personas nuevas"],
    columns: ["Ideas", "En producción", "Por aprobar", "Programado", "Publicado"], cycleWeeks: 1,
    types: [{ name: "Publicación", icon: "📝", colour: "#fb7185" }, { name: "Diseño", icon: "🎨", colour: "#a78bfa" }],
    fields: [list("Canal", ["Instagram", "TikTok", "YouTube", "Blog", "Correo", "Anuncios"]), text("Público")],
    rules: [{ when: "subtasks", of: "", then: "status", to: "Por aprobar" }, { when: "unblocked", of: "", then: "status", to: "En producción" }, RAISE_OVERDUE],
    tasks: [
      { title: "Definir el objetivo y el público", priority: 3, before: 28 },
      { title: "Escribir el mensaje principal", priority: 3, before: 21 },
      { title: "Armar el calendario de publicaciones", before: 18 },
      { title: "Diseñar las piezas", type: "Diseño", before: 10 },
      { title: "Medir los resultados y anotar qué repetir", before: 0 },
    ],
  },
  {
    id: "diseno", name: "Diseño", icons: ["🎨", "🖼️", "✏️", "🧩", "📐", "🪄"], colour: "#a78bfa",
    hint: "De la investigación a la pieza aprobada, ronda a ronda.",
    example: ["Nueva imagen de la marca", "Que se reconozca sin leer el nombre"],
    columns: ["Por explorar", "Diseñando", "En revisión", "Aprobado"], cycleWeeks: 1,
    types: [{ name: "Pieza", icon: "🖼️", colour: "#a78bfa" }, { name: "Investigación", icon: "🔎", colour: "#38bdf8" }],
    fields: [number("Ronda", true), text("Enlace al diseño")],
    rules: [{ when: "subtasks", of: "", then: "status", to: "En revisión" }, closeGroup("Aprobado"), RAISE_OVERDUE],
    tasks: [
      { title: "Reunir referencias y lo que ya existe", type: "Investigación", before: 28 },
      { title: "Escribir qué tiene que lograr", priority: 3, before: 25 },
      { title: "Bocetar tres caminos distintos", type: "Pieza", before: 18 },
      { title: "Desarrollar el elegido", type: "Pieza", priority: 3, before: 9 },
      { title: "Entregar los archivos finales", before: 0 },
    ],
  },
  {
    id: "clientes", name: "Clientes", icons: ["🤝", "💼", "📦", "🧾", "🏗️", "☎️"], colour: "#4ade80",
    hint: "Encargos que van y vienen, con su importe y su cobro.",
    example: ["Web para Café Luna", "Entregar a tiempo y sin sorpresas"],
    columns: ["Por hacer", "En curso", "Con el cliente", "Entregado"], cycleWeeks: 0,
    types: [{ name: "Reunión", icon: "🗓️", colour: "#38bdf8" }, { name: "Cambio pedido", icon: "🔁", colour: "#ff9632" }],
    fields: [text("Cliente", true), number("Importe"), { name: "Cobrado", kind: "check", options: [], card: true }],
    rules: [{ when: "created", of: "Cambio pedido", then: "priority", to: "3" }, { when: "unblocked", of: "", then: "status", to: "En curso" }, RAISE_OVERDUE],
    tasks: [
      { title: "Acordar qué se entrega, cuándo y por cuánto", type: "Reunión", priority: 4, before: 30 },
      { title: "Pedir al cliente el material", before: 25 },
      { title: "Preparar la primera propuesta", priority: 3, before: 14 },
      { title: "Recoger sus cambios", type: "Reunión", before: 7 },
      { title: "Entregar y cobrar", priority: 3, before: 0 },
    ],
  },
  {
    id: "clases", name: "Clases", icons: ["🎓", "📚", "🧪", "✏️", "🧠", "🌎"], colour: "#38bdf8",
    hint: "Una materia, un curso o un trabajo en grupo, con sus entregas.",
    example: ["Biología, segundo semestre", "Aprobar con más de ocho"],
    columns: ["Por hacer", "En curso", "Por entregar", "Entregado"], cycleWeeks: 1,
    types: [{ name: "Examen", icon: "📝", colour: "#f2555a" }, { name: "Lectura", icon: "📖", colour: "#38bdf8" }],
    fields: [text("Materia", true), number("Nota")],
    rules: [{ when: "created", of: "Examen", then: "priority", to: "4" }, { when: "subtasks", of: "", then: "status", to: "Por entregar" }, RAISE_OVERDUE],
    tasks: [
      { title: "Leer el programa y anotar las fechas de entrega", type: "Lectura", priority: 3, before: 28 },
      { title: "Repartir los temas", before: 25 },
      { title: "Reunir el material", before: 18 },
      { title: "Preparar la primera entrega", priority: 3, before: 7 },
    ],
  },
  {
    id: "evento", name: "Evento", icons: ["🎪", "🎉", "💍", "🎤", "🎂", "✈️"], colour: "#ff9632",
    hint: "Una fecha fija: las tareas se reparten hacia atrás desde ese día.",
    example: ["Boda de Ana y Luis", "Que todo esté confirmado una semana antes"],
    columns: ["Por hacer", "En gestión", "Confirmado", "Listo"], cycleWeeks: 0,
    types: [{ name: "Proveedor", icon: "🚚", colour: "#ff9632" }, { name: "Pago", icon: "💳", colour: "#4ade80" }],
    fields: [number("Costo", true), text("Contacto")],
    rules: [{ when: "created", of: "Proveedor", then: "label", to: "pedir precio" }, { when: "created", of: "Pago", then: "priority", to: "3" }, RAISE_OVERDUE],
    tasks: [
      { title: "Fijar el lugar y el presupuesto", priority: 4, before: 60 },
      { title: "Hacer la lista de invitados", before: 45 },
      { title: "Pedir precios a los proveedores", type: "Proveedor", before: 40 },
      { title: "Enviar las invitaciones", before: 30 },
      { title: "Escribir el horario del día", before: 10 },
      { title: "Repartir quién hace qué", before: 5 },
    ],
  },
  {
    id: "personal", name: "Personal", icons: ["🌱", "🏠", "✈️", "💪", "🛠️", "💰"], colour: "#facc15",
    hint: "Una mudanza, un viaje o ese pendiente de hace meses.",
    example: ["Mudanza a la casa nueva", "Dormir allí el primer fin de semana"],
    columns: ["Algún día", "Esta semana", "En curso", "Hecho"], cycleWeeks: 0,
    types: [{ name: "Compra", icon: "🛒", colour: "#4ade80" }, { name: "Trámite", icon: "📄", colour: "#38bdf8" }],
    fields: [number("Costo", true)],
    rules: [{ when: "created", of: "Trámite", then: "priority", to: "3" }, RAISE_OVERDUE],
    tasks: [
      { title: "Escribir cómo se ve cuando esté terminado", priority: 3, before: 28 },
      { title: "Hacer la lista de lo que falta", before: 25 },
      { title: "Calcular cuánto va a costar", before: 21 },
      { title: "Dar el primer paso, aunque sea pequeño", priority: 3, before: 18 },
    ],
  },
  {
    id: "blanco", name: "En blanco", icons: ["", "📁", "🌐", "⭐", "🧭", "🛠️"], colour: "",
    hint: "Las columnas de siempre y nada más. Lo armas a tu modo.",
    example: ["Portafolio web", "Qué quieres lograr, en una frase"],
    columns: ["Por hacer", "En curso", "En revisión", "Hecho"], cycleWeeks: 0, types: [], fields: [], rules: [], tasks: [],
  },
];

export const projectKind = (id: unknown): ProjectKind | undefined => PROJECT_KINDS.find((k) => k.id === id);

/** When each first task is due (`YYYY-MM-DD`, empty = without a date), counting back from the delivery: what would be late already is for today. */
export function stepDates(kind: Pick<ProjectKind, "tasks">, deadline: string, today: string): string[] {
  return kind.tasks.map((t) => {
    if (t.before === undefined || !deadline || deadline < today) return "";
    const day = addDays(deadline, -t.before);
    return day < today ? today : day;
  });
}
