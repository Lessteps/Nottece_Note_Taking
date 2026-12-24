// Copy and paste: when the answer brought from a web chat asks for data, the app looks it up and leaves it copied
// for the same chat. See api/chatLookups.ts for the providers that answer inside the app.

import { api } from "./bridge";
import { LOOK_AT_PAGE, splitChatActions } from "./chatActions";
import { copyText } from "./clipboard";

/** The answers of a conversation: there is the card that accepted a whole task in the browser. */
export const answersOf = (messages: Array<{ role: string; content: string }>): string[] => messages.filter((m) => m.role === "assistant").map((m) => m.content);

/** What to tell the person, or null when the answer asks for nothing. */
export async function lookupByHand(reply: string, talk: string[], own?: string, lead = "Pidió datos de la app."): Promise<string | null> {
  if (!splitChatActions(reply, 0).lookups.length) return null;
  try {
    const { text } = await api.chatLookup(reply, own, talk);
    return (await copyText(text))
      ? `${lead} Los datos ya están copiados: pégalos en ese mismo chat y trae su respuesta con «Pegar respuesta».`
      : `${lead} Los datos no se pudieron copiar. Vuelve a pegar su respuesta.`;
  } catch (e) {
    return `${lead} Los datos no se pudieron buscar: ${(e as Error).message}`;
  }
}

/** After a page the person accepted: null when the assistant answers inside the app and can go on by itself. */
export async function pageByHand(talk: string[], own?: string): Promise<string | null> {
  const { config } = await api.aiSettings();
  return config.is_bridge ? lookupByHand(LOOK_AT_PAGE, talk, own, "La página ya está abierta.") : null;
}
