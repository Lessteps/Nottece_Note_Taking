// The permission to use the browser alone: one card accepts one task. It is for the conversation that asked for it, ends
// with the answer, and is only in memory. What it lets the chat do is decided in api/skills/web.ts.

import type { ChatMessage } from "../core/aiClient.js";
import { GO_ON, splitChatActions } from "../lib/chatActions.js";
import type { AppState } from "./appState.js";

export interface WebTask {
  mark: string;
  until: number;
}

/** What the chat is doing in the browser. */
export interface WebUse {
  task?: WebTask;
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
export function taskOf(app: AppState, messages: ChatMessage[]): WebTask | undefined {
  if (messages.at(-1)?.content.trim() !== GO_ON) endTask(app);
  return taskIn(app, messages.filter((m) => m.role === "assistant").map((m) => m.content));
}

/** The task that was accepted in a conversation, from the answers it has. */
export function taskIn(app: AppState, answers: string[]): WebTask | undefined {
  const task = app.web?.task;
  if (!task || !isLive(app, task)) return undefined;
  return answers.some((a) => splitChatActions(a, 0).cards.some((c) => c.fence === "web-action" && sameCard(c.body, task.mark))) ? task : undefined;
}

/** It is asked before each thing it does: the person may have ended it in the middle of an answer. */
export const isLive = (app: AppState, task: WebTask | undefined): boolean => Boolean(task) && app.web.task === task && Date.now() <= task!.until;

export function endTask(app: AppState): void {
  if (app.web?.task) app.web.task = undefined;
}

/** After these the chat goes on by itself. */
const LEADS_ON = new Set(["open_page", "search", "browse", "click", "fill"]);
const leadsOn = (body: string): boolean => {
  try {
    return LEADS_ON.has(String((JSON.parse(body) as { action?: unknown }).action));
  } catch {
    return false;
  }
};

/** The answer ended. The task only goes on if it left a card of the browser for the person. */
export function endTurn(app: AppState, task: WebTask, answer: string): void {
  if (app.web.task !== task) return;
  const waits = splitChatActions(answer, 0).cards.some((c) => c.fence === "web-action" && leadsOn(c.body));
  app.web.task = waits ? { ...task, until: Date.now() + TASK_MS } : undefined;
}
