// The permission to use the browser alone: one card accepts one task. It is for the conversation that asked for it, ends
// with the answer, and is only in memory. What it lets the chat do is decided in api/skills/web.ts.

import type { ChatMessage } from "../core/aiClient.js";
import { GO_ON, splitChatActions } from "../lib/chatActions.js";
import type { AppState } from "./appState.js";

/** What the chat is doing in the browser. */
export interface WebUse {
  task?: { mark: string; until: number };
  /** The last text searched for the person. */
  search?: string;
  /** Google asked whether it was a robot: until then it is not used. */
  noGoogleUntil?: number;
}

/** How long a task waits for the person. */
const TASK_MS = 10 * 60_000;

export function startTask(app: AppState, proposal: unknown): void {
  app.web.task = { mark: JSON.stringify(proposal), until: Date.now() + TASK_MS };
}

const sameCard = (body: string, mark: string): boolean => {
  try {
    return JSON.stringify(JSON.parse(body)) === mark;
  } catch {
    return false;
  }
};

/** Does this turn go on with an accepted task? A new question of the person ends whatever there was. */
export function hasTask(app: AppState, messages: ChatMessage[]): boolean {
  const task = app.web?.task;
  if (!task) return false;
  if (messages.at(-1)?.content.trim() !== GO_ON || Date.now() > task.until) {
    app.web.task = undefined;
    return false;
  }
  return messages.some((m) => m.role === "assistant" && splitChatActions(m.content, 0).cards.some((c) => c.fence === "web-action" && sameCard(c.body, task.mark)));
}

/** The answer ended. The task only goes on if it left a card of the browser for the person. */
export function endTurn(app: AppState, answer: string): void {
  const waits = splitChatActions(answer, 0).cards.some((c) => c.fence === "web-action");
  if (app.web.task) app.web.task = waits ? { ...app.web.task, until: Date.now() + TASK_MS } : undefined;
}
