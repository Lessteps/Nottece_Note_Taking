// The proposals inside an answer. The backend reads them (api/modules/chatActions.ts); here they are only found.

/** A proposal as the backend receives it. The key belongs to one card of one message, and never changes. */
export interface ChatCardRef {
  key: string;
  fence: string;
  body: string;
  /** The module whose own assistant wrote it. The app says it, never the model. */
  own?: string;
}

/** Something the model asks the app before answering. The app has already answered it. */
export interface ChatLookup {
  fence: string;
  body: string;
}

/** Where a card takes the person: a screen, a section of Settings, a note or a web page. */
export type ChatPlace = { screen: string } | { settings: string } | { note: string } | { url: string };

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
  /** It opens something instead of saving it. */
  open?: ChatPlace;
  /** It uses the open web page: it cannot be undone, and it is read whole before accepting it. */
  page?: true;
  /** What its button says, when it is not the usual. */
  accept?: string;
  error?: string;
}

/** What the chat may do with a module: nothing, only see it, or also propose changes. */
export type ChatPermission = boolean | "see";

/** Where the person changes it. */
export const PERMISSIONS_PLACE = "Configuración › Inteligencia artificial › Permisos";

/** A module the chat can work with. `allowed` is null until the person decides. */
export interface ChatSkill {
  id: string;
  name: string;
  /** What reaches the AI if it is allowed, when the name does not say it. */
  sees?: string;
  /** Language of what it asks: `finance-consulta`. */
  asks: string;
  allowed: ChatPermission | null;
}

/** What the app says for the person when a page is ready, so that the assistant goes on by itself. */
export const GO_ON = "Listo, ya está en el navegador. Sigue con lo que te pedí.";
/** How it looks at the open page. */
export const LOOK_AT_PAGE = '```web-consulta\n{"page":"abierta"}\n```';

/** After it there is a page the assistant has not seen. */
export const leadsToPage = (card: ChatCard): boolean => Boolean(card.page || (card.open && "url" in card.open));

// `nv-action` belongs to the notes assistant and has its own card.
const START = /```((?!nv-)[a-z]+-(?:action|consulta))[ \t]*\r?\n?/g;
/** More marks than these inside one proposal are not tried one by one. */
const MAX_MARKS = 200;

const isLookup = (fence: string): boolean => fence.endsWith("-consulta");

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
    // Another block starts here: this one was over before.
    if (/^```(?!nv-)[a-z]+-(?:action|consulta)/.test(content.slice(i, i + 40)) && content[i - 1] === "\n") break;
    marks.push(i);
  }
  const whole = marks.find((i) => /[}\]]\s*$/.test(content.slice(Math.max(from, i - 20), i)) && isJson(content.slice(from, i)));
  // Broken: up to a mark in a line of its own, because inside a JSON text there are no real line breaks.
  return whole ?? marks.find((i) => content[i - 1] === "\n") ?? (writing ? undefined : marks[0]) ?? -1;
}

/** The fence itself may still be arriving. */
const HALF = /(```[a-z-]*|\n`{1,2})$/;

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Separates an answer into what is read, what it proposes and what it looked up. `at` tells apart two messages that say the same. */
export function splitChatActions(content: string, at: number, writing = false): { text: string; cards: ChatCardRef[]; lookups: ChatLookup[] } {
  const cards: ChatCardRef[] = [];
  const lookups: ChatLookup[] = [];
  const add = (fence: string, body: string): void => {
    if (isLookup(fence)) {
      lookups.push({ fence, body });
      return;
    }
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
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), cards, lookups };
}

/** The text of an answer still being written, without the block that is on its way. */
export function textWhileWriting(content: string): string {
  return splitChatActions(content, 0, true).text.replace(/```(?!nv-)[a-z]+-(?:action|consulta)[\s\S]*$/, "").replace(HALF, "").trimEnd();
}

/** Where an answer has to stop because it asked and went on without waiting; -1 while it has not. */
export function lookupsEnd(content: string): number {
  START.lastIndex = 0;
  for (let m = START.exec(content); m; m = START.exec(content)) {
    const end = endOf(content, START.lastIndex, true);
    if (end < 0) return -1;
    START.lastIndex = end + 3;
    if (!isLookup(m[1]!)) continue;
    const next = content.slice(end + 3).trimStart();
    // Nothing yet, or maybe another lookup.
    if (!next || /^(`{1,2}|```[a-z-]*)$/.test(next) || /^```[a-z]+-consulta\s/.test(next)) continue;
    return end + 3;
  }
  return -1;
}
