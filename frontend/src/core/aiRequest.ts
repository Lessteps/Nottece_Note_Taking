// The body of each chat request. What a model accepts depends on its generation, and a parameter it no longer knows is
// a 400, so the rule is: send the optional ones only to the models known to take them.
import type { AIConfig, ChatMessage, MultimodalChatMessage } from "./aiClient.js";

/** Newer models think before writing and that counts against the limit: without this room a short limit is an empty answer. */
export const THINKING_ROOM = 8000;

/** Claude up to 4.6 (4.5 for Haiku). Later ones reject `temperature` and think by default. */
const CLAUDE_WITH_TEMPERATURE = /^claude-(?:instant|[23]\b|(?:opus|sonnet|haiku)-4-(?:[0-6]\b|\d{8}))/;
/** OpenAI models before the reasoning ones. */
const OPENAI_WITH_TEMPERATURE = /^(?:chatgpt-4o|gpt-[34])/;

function isOpenAiServer(cfg: AIConfig): boolean {
  try {
    return cfg.provider === "openai" && new URL(cfg.base_url).hostname === "api.openai.com";
  } catch {
    return false;
  }
}

export function openAiBody(cfg: AIConfig, messages: (ChatMessage | MultimodalChatMessage)[], stream: boolean): Record<string, unknown> {
  const base = { model: cfg.model, messages, stream };
  if (!isOpenAiServer(cfg)) return { ...base, temperature: cfg.temperature, max_tokens: cfg.max_tokens };
  return OPENAI_WITH_TEMPERATURE.test(cfg.model)
    ? { ...base, temperature: cfg.temperature, max_completion_tokens: cfg.max_tokens }
    : { ...base, max_completion_tokens: cfg.max_tokens + THINKING_ROOM };
}

export function anthropicBody(cfg: AIConfig, messages: ChatMessage[]): Record<string, unknown> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
  return {
    model: cfg.model,
    ...(system ? { system } : {}),
    messages: messages.filter((m) => m.role !== "system"),
    ...(CLAUDE_WITH_TEMPERATURE.test(cfg.model)
      ? { max_tokens: cfg.max_tokens, temperature: Math.min(1, cfg.temperature) }
      : { max_tokens: cfg.max_tokens + THINKING_ROOM }),
  };
}

export function anthropicHeaders(cfg: AIConfig): Record<string, string> {
  return { "x-api-key": cfg.api_key, "anthropic-version": "2023-06-01" };
}

export const REFUSED_MSG = "Claude no quiso responder a este mensaje. Reformúlalo o elige otro modelo.";
export const CUT_MSG = "El modelo gastó todo su límite antes de escribir la respuesta. Sube «Máx. tokens» en Ajustes > IA.";

/** The server's own words, after what the person can do about it. */
export function explainHttp(status: number, text: string): string {
  const detail = `HTTP ${status}: ${text.slice(0, 400)}`;
  if (status === 401) return `El proveedor no aceptó la API key. Revísala en Ajustes > IA.\n${detail}`;
  if (status === 404) return `El proveedor no encontró ese modelo o esa dirección. Pulsa «Buscar modelos» en Ajustes > IA y elige otro.\n${detail}`;
  return detail;
}
