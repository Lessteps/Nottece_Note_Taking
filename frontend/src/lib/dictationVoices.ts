// The voice models the dictation can use. Each one was measured with real recordings before being offered here
// (see docs/OPTIONAL_DICTATION_BOUNDARY.md); their files are in src/api/dictationStore.ts.

interface Voice {
  id: string;
  name: string;
  languages: string;
  description: string;
  recommended?: boolean;
}

const VOICES = [
  {
    id: "parakeet-v3", name: "Preciso", languages: "Español e inglés", recommended: true,
    description: "Reconoce el idioma por su cuenta. Se equivoca en unas 5 palabras de cada 100 y usa hasta 1,5 GB de memoria mientras escribe.",
  },
  {
    id: "fastconformer-es", name: "Ligero en español", languages: "Solo español",
    description: "El más rápido y el que menos ocupa. Se equivoca en unas 8 palabras de cada 100 y usa unos 550 MB de memoria.",
  },
  {
    id: "moonshine-en", name: "Ligero en inglés", languages: "Solo inglés",
    description: "Rápido y para equipos con poca memoria. Se equivoca en unas 11 palabras de cada 100 y usa unos 600 MB de memoria.",
  },
] as const satisfies readonly Voice[];

export type DictationVoiceId = (typeof VOICES)[number]["id"];
export type DictationVoice = Voice & { id: DictationVoiceId };

/** The first one is what «Instalar» brings. */
export const DICTATION_VOICES: readonly [DictationVoice, ...DictationVoice[]] = VOICES;

export const isDictationVoiceId = (id: unknown): id is DictationVoiceId => DICTATION_VOICES.some((v) => v.id === id);

export interface DictationVoiceStatus {
  id: DictationVoiceId;
  status: "missing" | "active" | "damaged" | "outdated";
  byteLength: number;
  /** The one that listens. */
  inUse: boolean;
}

export interface DictationVoices {
  voices: DictationVoiceStatus[];
  /** The one that is being downloaded. */
  downloading: DictationVoiceId | null;
}
