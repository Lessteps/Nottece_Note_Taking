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
      "Empieza con una de ocho plantillas, que arman el tablero con sus tareas, tipos, campos y reglas, y las fechas contadas desde la entrega.",
      "Organiza el trabajo en un tablero Kanban, una lista o un calendario.",
      "En los de software, organiza el trabajo en épicas e historias, con puntos y criterios de aceptación.",
      "Prepara versiones con sus notas, mide la velocidad de cada ciclo y mira las épicas en una hoja de ruta.",
      "Crea tus propios tipos y campos, guarda filtros con nombre y cambia varias tareas a la vez.",
      "Trae tus proyectos de Jira, o de cualquier CSV, y convierte una idea en una épica con historias usando tu IA.",
      "Anota rápido en la bandeja y decide después si va al backlog, a un ciclo o se descarta.",
      "Divide el tablero en carriles por épica, responsable o prioridad, con tarjetas detalladas o compactas.",
      "Deja la rutina a las reglas: cerrar una épica terminada, subir la prioridad de lo que vence o asignar lo que entra en una columna.",
      "Trabaja por ciclos de 1, 2 o 4 semanas: lo que no termines pasa solo al siguiente.",
      "Mira en «Mi trabajo» lo vencido, lo de hoy y lo bloqueado de todos tus proyectos.",
      "Pon un responsable a cada tarea y marca cuáles esperan a otras.",
      "Comenta cada tarea y consulta el historial de sus cambios.",
      "Muestra los vencimientos en el Calendario y en la Vista General.",
    ],
    data: [
      "Proyectos, tareas, ciclos, personas, comentarios y notas: archivos en tu bóveda, en .notevault/proyectos.",
      "Las personas son solo nombres en tu bóveda: el proyecto todavía no se comparte con sus equipos.",
    ],
    screenshots: [
      { file: "proyectos-1", alt: "Tablero de un proyecto, con el responsable de cada tarea y las bloqueadas" },
      { file: "proyectos-2", alt: "Planificar: el ciclo actual, el próximo y el backlog" },
      { file: "proyectos-3", alt: "Mi trabajo, con lo que toca hoy de todos los proyectos" },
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
  notas: {
    features: [
      "Escribe en Markdown, con lectura, edición y vista dividida.",
      "Recorre tus carpetas en el explorador y busca por nombre, contenido o etiqueta.",
      "Enlaza unas notas con otras y mira cómo se conectan en el grafo.",
      "Abre cada día su nota diaria y crea notas a partir de tus plantillas.",
      "Deja que el chat busque, lea y proponga cambios en tus notas, si le das permiso.",
    ],
    data: [
      "Tus notas son archivos Markdown en la carpeta de tu bóveda. Desinstalar Notas nunca las mueve ni las borra.",
      "Sin Notas, los demás módulos siguen abriendo las notas que usan.",
    ],
    screenshots: [
      { file: "notas-1", alt: "Una nota abierta junto al explorador de la bóveda" },
      { file: "notas-2", alt: "Grafo de las notas y sus enlaces" },
    ],
  },
  tareas: {
    features: [
      "Anota pendientes con fecha, hora, prioridad y materia, y márcalos al terminar.",
      "Míralos en una tabla con filtros o en un calendario propio.",
      "Repite una tarea cada día, semana o mes: al terminarla pasa sola a la siguiente fecha.",
      "Pon recordatorios, que aparecen mientras la app está abierta.",
      "Muestra las tareas en el Calendario y en la Vista General.",
    ],
    data: ["Cada tarea es un archivo Markdown en tu bóveda, en .notevault/tareas."],
    screenshots: [
      { file: "tareas-1", alt: "Tabla de tareas, con su estado, prioridad y fecha" },
      { file: "tareas-2", alt: "Calendario de tareas del mes" },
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
      "Abre páginas sin salir de la app y ten varias a mano en la lista de la derecha.",
      "Guarda la página abierta en marcadores con un clic, y mira en el historial qué visitaste cada día.",
      "Pon un límite de minutos por día a un sitio. Solo cuenta el tiempo que la página está a la vista y, cuando se acaba, se cierra hasta mañana.",
      "Bloquea un sitio entero o solo una parte, como los videos cortos. Con el modo enfoque se abren únicamente los sitios que elijas.",
      "Mira cuánto tiempo pasas en cada sitio, hoy y en la semana.",
      "Permite que el chat lea la página abierta y te proponga abrir otras, si le das permiso.",
      "Sin él, los enlaces se abren en el navegador de tu equipo.",
    ],
    data: [
      "Marcadores, historial, tiempo de uso y restricciones: en tu bóveda, en .notevault/web.",
      "Las sesiones que inicias en los sitios y la lista de páginas abiertas se guardan en este equipo, y siguen ahí si lo desinstalas.",
    ],
    screenshots: [
      { file: "web-1", alt: "Una receta abierta en el navegador, con la lista de páginas a la derecha" },
      { file: "web-2", alt: "Tiempo por sitio, con los límites diarios y el total de cada día de la semana" },
      { file: "web-3", alt: "Sitios bloqueados y límites diarios" },
    ],
  },
  dictado: {
    features: [
      "Agrega un micrófono a todos los chats de la app: pulsa, habla, pulsa otra vez y tus palabras se escriben en el cuadro.",
      "Elige el modelo de voz que le vaya a tu equipo: uno preciso, que entiende español e inglés sin que elijas el idioma, y dos ligeros, uno para cada idioma.",
      "Descarga los que quieras y cambia de uno a otro desde esta página.",
      "Pone los signos de puntuación y graba hasta dos minutos cada vez.",
      "No envía nada por su cuenta: puedes corregir el texto antes de enviarlo.",
      "Solo usa memoria mientras escribe, y la libera a los tres minutos.",
    ],
    data: [
      "Tu voz se convierte en texto en este equipo: no se sube a internet ni se guarda.",
      "Descarga una sola vez el motor sherpa-onnx (Apache 2.0) y los modelos que elijas: Parakeet y FastConformer de NVIDIA (CC BY 4.0) y Moonshine de Useful Sensors (MIT). Se borran al desinstalarlo.",
    ],
    screenshots: [
      { file: "dictado-1", alt: "El micrófono grabando en el chat, con lo que ya se dijo escrito en el cuadro" },
      { file: "dictado-2", alt: "Los tres modelos de voz, con su tamaño y el que está en uso" },
    ],
  },
};
