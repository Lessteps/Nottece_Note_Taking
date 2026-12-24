// Copy and paste: when the answer brought from a web chat asks for data, the app looks it up and leaves it copied
// for the same chat. See api/chatLookups.ts for the providers that answer inside the app.

import { api } from "./bridge";
import { splitChatActions } from "./chatActions";
import { copyText } from "./clipboard";

/** What to tell the person, or null when the answer asks for nothing. */
export async function lookupByHand(reply: string, own?: string): Promise<string | null> {
  if (!splitChatActions(reply, 0).lookups.length) return null;
  try {
    const { text } = await api.chatLookup(reply, own);
    return (await copyText(text))
      ? "Pidió datos de la app. Ya están copiados: pégalos en ese mismo chat y trae su respuesta con «Pegar respuesta»."
      : "Pidió datos de la app, pero no se pudieron copiar. Vuelve a pegar su respuesta.";
  } catch (e) {
    return `Pidió datos de la app, pero no se pudieron buscar: ${(e as Error).message}`;
  }
}
