// The habits a new vault starts with. Apart from the engine: the app uses them to tell the user's habits from its own.

export const CONFIG_VERSION = 3;
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const MON_WED_FRI = [0, 2, 4] as const;
export const TUESDAY = [1] as const;

export interface HabitSubtask {
  id: string;
  name: string;
}

export interface HabitConfig {
  id: string;
  name: string;
  icon: string;
  days: number[];
  subtasks: HabitSubtask[];
  repeat?: string;
  start_date?: string;
  end_date?: string;
  paused_from?: string;
  time?: string;
  duration_min?: number;
  in_calendar?: boolean;
  reminder_min?: number;
  colour?: string;
  notes?: string;
  [key: string]: unknown;
}

export const DEFAULT_HABITS: readonly HabitConfig[] = [
  { id: "nophone", name: "Sin celular 30 min al despertar", icon: "📵", days: [...ALL_DAYS], subtasks: [] },
  { id: "bed", name: "Preparar la cama", icon: "🛏", days: [...ALL_DAYS], subtasks: [] },
  { id: "water", name: "Tomar un vaso de agua", icon: "💧", days: [...ALL_DAYS], subtasks: [] },
  { id: "teeth", name: "Cepillarme", icon: "🪥", days: [...ALL_DAYS], subtasks: [] },
  { id: "food", name: "Comida", icon: "🍽", days: [...ALL_DAYS], subtasks: [] },
  { id: "shower", name: "Ducha", icon: "🚿", days: [...ALL_DAYS], subtasks: [] },
  { id: "gym", name: "Ir al gimnasio", icon: "🏋", days: [...ALL_DAYS], subtasks: [] },
  { id: "nofa", name: "Nofa", icon: "🚫", days: [...ALL_DAYS], subtasks: [] },
  { id: "nomusic", name: "Nomusic", icon: "🎵", days: [...ALL_DAYS], subtasks: [] },
  { id: "reading", name: "Lectura", icon: "📖", days: [...ALL_DAYS], subtasks: [] },
  { id: "hairwash", name: "Lavarme el cabello", icon: "🧴", days: [...MON_WED_FRI], subtasks: [] },
  { id: "haircare", name: "Aplicarme productos del cabello", icon: "💆", days: [...TUESDAY], subtasks: [] },
  {
    id: "coding",
    name: "Programar",
    icon: "💻",
    days: [...ALL_DAYS],
    subtasks: [
      { id: "theory", name: "Estudiar teoría" },
      { id: "practice", name: "Practicar código" },
      { id: "review", name: "Repasar lo aprendido" },
    ],
  },
  { id: "math", name: "Matemáticas", icon: "🧮", days: [...ALL_DAYS], subtasks: [] },
  { id: "language", name: "Lenguaje", icon: "🗣", days: [...ALL_DAYS], subtasks: [] },
];
