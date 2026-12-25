/** Asking the AI for something with a shape (JSON, a whole note), not for a chat answer. */

import { currentAiSignal } from "./aiAbort";
import { AIConfig, sendChat } from "./aiClient";

/**
 * A reasoning model spends part of max_tokens thinking before it writes, so the
 * chat's small budget (1500 by default) returns an EMPTY answer for anything
 * structured (measured with deepseek: exercises and practice plans came back
 * blank). Structured calls get a generous budget, and one bigger retry when the
 * answer still comes back empty.
 */
const STRUCTURED_BUDGETS = [6000, 14000, 24000];
/**
 * `accept` lets a caller reject an answer that is not usable yet — typically one cut
 * off by the token limit — and retry with the next, bigger budget.
 */
export async function askStructured(
  cfg: AIConfig,
  messages: Array<{ role: string; content: string }>,
  accept: (reply: string) => boolean = () => true,
): Promise<string> {
  let reply = "";
  for (const budget of STRUCTURED_BUDGETS) {
    const wide = new AIConfig({ ...cfg.toDict(), max_tokens: Math.max(cfg.max_tokens, budget), include_note: false });
    const signal = currentAiSignal(); // «Ejecutar plan» cancela de verdad: la señal ambiental mata la petición
    reply = signal ? await sendChat(wide, messages as any, { signal }) : await sendChat(wide, messages as any);
    if (reply.trim() && accept(reply)) return reply;
  }
  return reply;
}
