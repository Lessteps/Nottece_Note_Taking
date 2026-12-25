// The templates a new project can start from: its columns, its rhythm and some first tasks. Pure: the interface shows them and the API creates the tasks.

export interface ProjectKind {
  id: string;
  name: string;
  icon: string;
  hint: string;
  /** The last one is the column of what is done. */
  columns: string[];
  /** Weeks of each cycle; 0 = without cycles. */
  cycleWeeks: 0 | 1 | 2 | 4;
  /** What it works with; without it, as any project. */
  mode?: "software";
  /** `within` is the place in this list of the one that holds it. */
  tasks: Array<{ title: string; priority?: 1 | 2 | 3 | 4; type?: "Submeta" | "Historia"; within?: number }>;
}

export const PROJECT_KINDS: readonly ProjectKind[] = [
  {
    id: "blanco", name: "En blanco", icon: "", hint: "Las columnas de siempre, sin tareas.",
    columns: ["Por hacer", "En curso", "En revisión", "Hecho"], cycleWeeks: 0, tasks: [],
  },
  {
    id: "software", name: "Software", icon: "💻", hint: "Construir y mejorar un producto por ciclos.",
    columns: ["Por hacer", "En curso", "En revisión", "Hecho"], cycleWeeks: 2, mode: "software",
    tasks: [
      { title: "Primera versión", type: "Submeta", priority: 3 },
      { title: "Describir qué problema resuelve y para quién", priority: 3, within: 0 },
      { title: "Preparar el entorno de trabajo", within: 0 },
      { title: "La función principal, de principio a fin", type: "Historia", priority: 3, within: 0 },
      { title: "Entrar por primera vez y entender qué hacer", type: "Historia", within: 0 },
      { title: "Probarla con alguien y anotar lo que falla", within: 0 },
    ],
  },
  {
    id: "marketing", name: "Marketing", icon: "📣", hint: "Campañas y contenido, de la idea a la publicación.",
    columns: ["Ideas", "En producción", "Por aprobar", "Programado", "Publicado"], cycleWeeks: 1,
    tasks: [
      { title: "Definir el objetivo y el público", priority: 3 },
      { title: "Escribir el mensaje principal", priority: 3 },
      { title: "Armar el calendario de publicaciones" },
      { title: "Diseñar las piezas" },
      { title: "Medir los resultados y anotar qué repetir" },
    ],
  },
  {
    id: "clases", name: "Clases", icon: "🎓", hint: "Un curso, una materia o un trabajo en grupo.",
    columns: ["Por hacer", "En curso", "Por entregar", "Entregado"], cycleWeeks: 1,
    tasks: [
      { title: "Leer el programa y anotar las fechas de entrega", priority: 3 },
      { title: "Repartir los temas" },
      { title: "Reunir el material" },
      { title: "Preparar la primera entrega" },
    ],
  },
  {
    id: "evento", name: "Evento", icon: "🎪", hint: "Una fecha fija y muchas gestiones por confirmar.",
    columns: ["Por hacer", "En gestión", "Confirmado", "Listo"], cycleWeeks: 0,
    tasks: [
      { title: "Fijar la fecha, el lugar y el presupuesto", priority: 4 },
      { title: "Hacer la lista de invitados" },
      { title: "Pedir precios a los proveedores" },
      { title: "Enviar las invitaciones" },
      { title: "Escribir el horario del día" },
      { title: "Repartir quién hace qué" },
    ],
  },
  {
    id: "clientes", name: "Clientes", icon: "🤝", hint: "Encargos que van y vienen del cliente.",
    columns: ["Por hacer", "En curso", "Con el cliente", "Entregado"], cycleWeeks: 0,
    tasks: [
      { title: "Acordar qué se entrega, cuándo y por cuánto", priority: 4 },
      { title: "Pedir al cliente el material" },
      { title: "Preparar la primera propuesta" },
      { title: "Recoger sus cambios" },
      { title: "Entregar y cobrar", priority: 3 },
    ],
  },
];

export const projectKind = (id: unknown): ProjectKind | undefined => PROJECT_KINDS.find((k) => k.id === id);
