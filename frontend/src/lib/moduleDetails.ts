// What the store's module pages say. Only the interface reads it.
// The screenshots are in public/store and come from tools/store-screenshots.mjs.

export interface ModuleDetails {
  features: string[];
  /** What it keeps and where, in the user's words; the paths are the real ones (core/vaultFormat.ts). */
  data: string[];
  screenshots: { file: string; alt: string }[];
}

const COACH = "El asistente de IA es opcional. Solo si lo usas, envía tu consulta y los datos del módulo que necesita al proveedor que hayas configurado. Sus conversaciones se guardan en este equipo, fuera de la bóveda.";

export const MODULE_DETAILS: Record<string, ModuleDetails> = {
  ejercicio: {
    features: [
      "Arma tu rutina por día, con una biblioteca de 302 ejercicios ilustrados.",
      "Registra series, peso y repeticiones, y ve lo que hiciste la vez anterior.",
      "Sigue tu racha, tu peso, tus medidas y los músculos que trabajas.",
      "Muestra los entrenamientos en el Calendario y en la Vista General.",
    ],
    data: ["Rutinas, sesiones, perfil corporal, fotos y videos: en tu bóveda, en .notevault/ejercicio.", COACH],
    screenshots: [
      { file: "ejercicio-1", alt: "Vista general de Ejercicio, con la sesión del día y la racha" },
      { file: "ejercicio-2", alt: "Biblioteca de ejercicios" },
    ],
  },
  finanzas: {
    features: [
      "Registra gastos e ingresos en segundos, por categoría y cuenta.",
      "Reparte tu presupuesto en sobres y controla los pagos recurrentes.",
      "Crea metas de ahorro y recibe recordatorios en el Calendario.",
      "Revisa el mes con un resumen, informes y proyecciones.",
    ],
    data: ["Movimientos, cuentas, presupuestos, metas y facturas adjuntas: en tu bóveda, en .notevault/finanzas. No se conecta con tu banco.", COACH],
    screenshots: [
      { file: "finanzas-1", alt: "Diario de Finanzas, con los gastos del día" },
      { file: "finanzas-2", alt: "Resumen del mes, con ingresos, gastos y ahorro" },
    ],
  },
  alimentacion: {
    features: [
      "Anota lo que comes en cada comida, con calorías y macronutrientes.",
      "Lleva la cuenta del agua del día.",
      "Guarda tus alimentos y recetas para volver a usarlos.",
      "Define tus metas y mira las tendencias.",
    ],
    data: ["Diario, alimentos, recetas y perfil: en tu bóveda, en .notevault/alimentacion.", COACH, "Si también usas Ejercicio, el asistente tiene en cuenta tu perfil corporal: peso, sexo, edad y objetivo."],
    screenshots: [{ file: "alimentacion-1", alt: "Diario de Alimentación, con las comidas y los macronutrientes del día" }],
  },
  proyectos: {
    features: [
      "Organiza el trabajo en un tablero Kanban, una lista o un calendario.",
      "Divide cada proyecto en submetas e incidencias con prioridad y vencimiento.",
      "Escribe notas dentro de cada proyecto.",
      "Muestra los vencimientos en el Calendario y en la Vista General.",
    ],
    data: ["Proyectos, incidencias y notas: archivos Markdown en tu bóveda, en .notevault/proyectos."],
    screenshots: [
      { file: "proyectos-1", alt: "Tablero Kanban de un proyecto" },
      { file: "proyectos-2", alt: "Resumen de un proyecto, con su progreso" },
    ],
  },
  metas: {
    features: [
      "Divide cada meta en submetas, con plazos, prioridad y repeticiones.",
      "Mira el avance de cada meta y lo que toca hoy.",
      "Enlaza submetas con tus temas de estudio y tus hábitos: el avance se actualiza solo.",
      "Muestra los vencimientos en el Calendario y en la Vista General.",
    ],
    data: ["Metas, submetas y registro diario: en tu bóveda, en .notevault/metas.", "Mentor lee tus metas para proponer planes y puede crear una cuando se lo pides."],
    screenshots: [
      { file: "metas-1", alt: "Tablero de Metas, con el avance de cada una" },
      { file: "metas-2", alt: "Submetas de una meta" },
    ],
  },
  habits: {
    features: [
      "Marca tus hábitos cada día y mira tu racha.",
      "Elige los días, la hora y las subtareas de cada uno.",
      "Compara tu constancia por semana, mes y año.",
      "Escribe un diario breve de cada día.",
      "Muestra los que tienen hora en el Calendario y todos en la Vista General.",
    ],
    data: ["Hábitos, registro diario y diario personal: en tu bóveda, en .notevault/habits.", "Si usas Ejercicio, sus horarios se guardan con Ejercicio y no se van con Hábitos."],
    screenshots: [
      { file: "habits-1", alt: "Lista de hábitos del día, con su progreso" },
      { file: "habits-2", alt: "Vista general de Hábitos, con rachas y porcentajes" },
    ],
  },
  mentor: {
    features: [
      "Arma un plan de estudio por áreas con tus temas, tus fechas y tu tiempo.",
      "Te dice qué estudiar cada día y lo coloca en el Calendario.",
      "Marca en tus notas y temas cuáles están en tu ruta.",
      "Cuenta tus horas con un pomodoro en la barra superior.",
      "Reúne la práctica diaria, los temas atómicos y el gimnasio de habilidades.",
    ],
    data: [
      "Planes, conversaciones y registros de estudio: en tu bóveda, en .notevault/mentor.",
      "Tus notas, temas, ejercicios y repasos son de la app: siguen ahí sin Mentor.",
      "La IA es opcional. Solo si la usas, envía tu consulta y los datos del plan que necesita al proveedor que hayas configurado.",
    ],
    screenshots: [
      { file: "mentor-1", alt: "Lo que toca estudiar hoy, según el plan de Mentor" },
      { file: "mentor-2", alt: "Ruta del plan, con sus áreas y temas" },
    ],
  },
  player: {
    features: [
      "Reproduce tus podcasts, películas y charlas con la transcripción al lado.",
      "Repite una frase, cambia la velocidad o practica con dictado y shadowing.",
      "Graba tu voz para compararla.",
      "Sigue escuchando en el micro reproductor mientras usas otra pantalla.",
    ],
    data: [
      "La lista de fuentes: en tu bóveda, en .notevault/estudio/fuentes. Las transcripciones, las grabaciones y las copias de tus audios y videos: en la carpeta Fuentes de tu espacio de inglés.",
      "Los ejercicios que creas al practicar: en la carpeta 4 Escucha de ese mismo espacio.",
      "Usa archivos que ya tienes: no busca ni descarga contenido.",
    ],
    screenshots: [{ file: "player-1", alt: "Reproductor con las frases de la transcripción" }],
  },
  "acta-reunion": {
    features: ["Crea una nota con las secciones de un acta: participantes, temas, acuerdos y pendientes.", "Permite elegir el título predeterminado."],
    data: ["Cada acta es una nota normal de tu bóveda. El título predeterminado se guarda en este equipo."],
    screenshots: [],
  },
  web: {
    features: [
      "Abre páginas en una pestaña de la app, al lado de tus notas.",
      "Guarda marcadores y busca en tu historial.",
      "Mide cuánto tiempo pasas en cada sitio y bloquea los que te distraen.",
      "Permite que el chat lea la página abierta y te proponga abrir otras, si le das permiso.",
      "Sin él, los enlaces se abren en el navegador de tu equipo.",
    ],
    data: [
      "Marcadores, historial, tiempo de uso y restricciones: en tu bóveda, en .notevault/web.",
      "Las sesiones que inicias en los sitios y la lista de páginas abiertas se guardan en este equipo, y siguen ahí si lo desinstalas.",
    ],
    screenshots: [],
  },
  dictado: {
    features: [
      "Agrega un micrófono a todos los chats de la app: habla, pulsa otra vez y tus palabras se escriben en el cuadro.",
      "Entiende español e inglés sin que elijas el idioma, y pone los signos de puntuación.",
      "No envía nada por su cuenta: puedes corregir el texto antes de enviarlo.",
      "Graba hasta dos minutos cada vez.",
      "Usa entre 1 y 1,5 GB de memoria mientras escribe, y la libera a los tres minutos.",
    ],
    data: [
      "Tu voz se convierte en texto en este equipo: no se sube a internet ni se guarda.",
      "Descarga una sola vez el motor sherpa-onnx (Apache 2.0) y el modelo de voz Parakeet v3 de NVIDIA (CC BY 4.0). Se borran al desinstalarlo.",
    ],
    screenshots: [],
  },
};
