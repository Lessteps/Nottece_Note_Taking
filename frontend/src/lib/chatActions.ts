// The proposals inside an answer. The backend reads them (api/modules/chatActions.ts); here they are only found.

/** A proposal as the backend receives it. The key belongs to one card of one message, and never changes. */
export interface ChatCardRef {
  key: string;
  fence: string;
  body: string;
}

export interface ChatCard {
  key: string;
  module: string;
  moduleId: string;
  /** `blocked`: it cannot be done as things are now; `error` says why. */
  state: "ready" | "blocked" | "applied" | "discarded" | "undone";
  title: string;
  lines: Array<[string, string]>;
  danger?: boolean;
  undoable?: boolean;
  error?: string;
}

/** A module the chat can work with. `allowed` is null until the person decides. */
export interface ChatSkill {
  id: string;
  name: string;
  allowed: boolean | null;
}

// `nv-action` belongs to the notes assistant and has its own card.
const BLOCK = /```((?!nv-)[a-z]+-action)[ \t]*\r?\n?([\s\S]*?)```/g;
const OPEN = /```(?!nv-)[a-z]+-action(?![\s\S]*```)[\s\S]*$/;
/** The fence itself may still be arriving. */
const HALF = /```[a-z-]*$/;

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Separates an answer into what is read and what it proposes. `at` tells apart two messages that say the same. */
export function splitChatActions(content: string, at: number): { text: string; cards: ChatCardRef[] } {
  const cards: ChatCardRef[] = [];
  const add = (fence: string, body: string): void => {
    cards.push({ key: `${at}-${cards.length}-${hash(fence + body)}`, fence, body });
  };
  const text = (content ?? "").replace(BLOCK, (_all, fence: string, raw: string) => {
    const body = raw.trim();
    if (!body) return "";
    let many: unknown = null;
    try {
      many = JSON.parse(body);
    } catch {
      /* the backend says what is wrong */
    }
    // Some models put every change in one block, as a list.
    if (Array.isArray(many)) for (const one of many) add(fence, JSON.stringify(one));
    else add(fence, body);
    return "";
  });
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), cards };
}

/** The text of an answer still being written, without the proposal that is on its way. */
export function textWhileWriting(content: string): string {
  return splitChatActions(content, 0).text.replace(OPEN, "").replace(HALF, "").trimEnd();
}
