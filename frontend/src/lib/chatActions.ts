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
const START = /```((?!nv-)[a-z]+-action)[ \t]*\r?\n?/g;
/** More marks than these inside one proposal are not tried one by one. */
const MAX_MARKS = 200;

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** Where a proposal ends: its text may have code blocks inside, so the first mark is not always the last. */
function endOf(content: string, from: number, writing: boolean): number {
  const marks: number[] = [];
  for (let i = content.indexOf("```", from); i >= 0 && marks.length < MAX_MARKS; i = content.indexOf("```", i + 3)) {
    // Another proposal starts here: this one was over before.
    if (/^```(?!nv-)[a-z]+-action/.test(content.slice(i, i + 40)) && content[i - 1] === "\n") break;
    marks.push(i);
  }
  const whole = marks.find((i) => /[}\]]\s*$/.test(content.slice(Math.max(from, i - 20), i)) && isJson(content.slice(from, i)));
  // Broken: up to a mark in a line of its own, because inside a JSON text there are no real line breaks.
  return whole ?? marks.find((i) => content[i - 1] === "\n") ?? (writing ? undefined : marks.at(-1)) ?? -1;
}

/** The fence itself may still be arriving. */
const HALF = /(```[a-z-]*|\n`{1,2})$/;

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Separates an answer into what is read and what it proposes. `at` tells apart two messages that say the same. */
export function splitChatActions(content: string, at: number, writing = false): { text: string; cards: ChatCardRef[] } {
  const cards: ChatCardRef[] = [];
  const add = (fence: string, body: string): void => {
    cards.push({ key: `${at}-${cards.length}-${hash(fence + body)}`, fence, body });
  };
  const read = (fence: string, body: string): void => {
    if (!body) return;
    // Some models put every change in one block, as a list.
    const many: unknown = isJson(body) ? JSON.parse(body) : null; // the backend says what is wrong
    if (Array.isArray(many)) for (const one of many) add(fence, JSON.stringify(one));
    else add(fence, body);
  };
  const source = content ?? "";
  let text = "";
  let done = 0;
  START.lastIndex = 0;
  for (let m = START.exec(source); m; m = START.exec(source)) {
    const end = endOf(source, START.lastIndex, writing);
    if (end < 0) continue;
    read(m[1]!, source.slice(START.lastIndex, end).trim());
    text += source.slice(done, m.index);
    done = START.lastIndex = end + 3;
  }
  text += source.slice(done);
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), cards };
}

/** The text of an answer still being written, without the proposal that is on its way. */
export function textWhileWriting(content: string): string {
  return splitChatActions(content, 0, true).text.replace(/```(?!nv-)[a-z]+-action[\s\S]*$/, "").replace(HALF, "").trimEnd();
}
