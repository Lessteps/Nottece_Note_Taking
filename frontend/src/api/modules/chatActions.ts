// The chat's cards: what each proposal would do, doing it, taking it back, and which modules the chat may see.
// The modules are the installed ones: each brings its skill (see core/assistantSkill.ts).

import { ActionJournal, type JournalEntry } from "../../core/actionJournal.js";
import { AIConfig, LM_STUDIO, OLLAMA } from "../../core/aiClient.js";
import { askFence, type AssistantSkill, type Proposal } from "../../core/assistantSkill.js";
import { recordChanges, revertChanges } from "../../core/changeSet.js";
import { ApiError } from "../../core/errors.js";
import type { ChatCard, ChatCardRef, ChatPermission, ChatSkill } from "../../lib/chatActions.js";
import { AppConfig } from "../appConfig.js";
import { answerLookups } from "../chatLookups.js";
import { mustMayPropose } from "../chatSkillsPrompt.js";
import { endTask, taskIn } from "../webTask.js";
import type { AppState } from "../appState.js";

const MAX_CARDS = 60;

/** By its name: each installed module carries its own copy of the class. */
const isApiError = (e: unknown): e is Error => e instanceof Error && e.name === "ApiError";

/** Does what the chat reads stay on this computer? */
function staysHere(cfg: AIConfig): boolean {
  if (cfg.is_bridge || cfg.is_cli) return false;
  // Ollama asks for these through this computer, but runs them on its servers.
  if (/[:-]cloud$/i.test(cfg.model)) return false;
  try {
    const host = new URL(cfg.base_url).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\./.test(host);
  } catch {
    return cfg.provider === OLLAMA || cfg.provider === LM_STUDIO;
  }
}

export function chatActionsApi(app: AppState) {
  /** Cards being applied or undone: installing takes a while, and a second click must not do it again. */
  const working = new Set<string>();
  const journal = (): ActionJournal => new ActionJournal(AppConfig.get_chat_actions_file());

  const refOf = (raw: unknown): ChatCardRef => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ChatCardRef>;
    const key = String(r.key ?? "");
    if (!key || key.length > 200) throw new ApiError("Tarjeta inválida.");
    return { key, fence: String(r.fence ?? ""), body: String(r.body ?? "").slice(0, 60_000), ...(typeof r.own === "string" ? { own: r.own } : {}) };
  };

  const skillFor = (fence: string): AssistantSkill => {
    const skill = app.skills().find((s) => s.fence === fence);
    if (!skill) throw new ApiError("El módulo de esta propuesta no está instalado.");
    return skill;
  };

  /** What a card would do. Only what the person lets the chat change; what is already done can always be taken back. */
  const prepare = (skill: AssistantSkill, { body, own }: ChatCardRef) => {
    mustMayPropose(skill, own);
    let proposal: unknown;
    try {
      proposal = JSON.parse(body);
    } catch {
      proposal = null;
    }
    if (!proposal || typeof proposal !== "object" || Array.isArray(proposal)) throw new ApiError("La propuesta llegó incompleta. Pídele que la repita.");
    return skill.prepare(proposal as Proposal);
  };

  const cardOf = (ref: ChatCardRef, done: JournalEntry | undefined): ChatCard => {
    const skill = app.skills().find((s) => s.fence === ref.fence);
    const module = { module: skill?.name ?? "", moduleId: skill?.id ?? "" };
    if (done) {
      const undoable = done.state === "applied" && Boolean(skill) && Boolean(done.changes || done.data !== undefined);
      return { key: ref.key, ...module, state: done.state, title: done.title, lines: done.lines, undoable: undoable && !done.open && !done.page, ...(done.open ? { open: done.open } : {}), ...(done.page ? { page: true as const } : {}), ...(done.accept ? { accept: done.accept } : {}) };
    }
    try {
      const { title, lines, danger, open, page, accept } = prepare(skillFor(ref.fence), ref);
      return { key: ref.key, ...module, state: "ready", title, lines, ...(danger ? { danger } : {}), ...(open ? { open } : {}), ...(page ? { page } : {}), ...(accept ? { accept } : {}) };
    } catch (e) {
      return { key: ref.key, ...module, state: "blocked", title: "No se puede aplicar", lines: [], error: isApiError(e) ? e.message : "No se entendió la propuesta." };
    }
  };

  /** Now, or when it finishes: only what goes through the network or the desktop takes a while. */
  const then = <T, R>(value: T | Promise<T>, next: (value: T) => R, key: string): R | Promise<R> => {
    if (!(value instanceof Promise)) return next(value);
    working.add(key);
    return value.then(next).finally(() => working.delete(key));
  };
  const free = (key: string): void => {
    if (working.has(key)) throw new ApiError("Todavía se está haciendo.");
  };

  return {
    /** The installed modules the chat can work with, and whether the person lets it. */
    chat_skills(): { skills: ChatSkill[]; local: boolean; provider: string } {
      const access = AppConfig.get_chat_access();
      const cfg = AIConfig.fromDict(AppConfig.get_ai_config());
      return {
        skills: app.skills().map((s) => ({ id: s.id, name: s.name, ...(s.sees ? { sees: s.sees } : {}), asks: askFence(s), allowed: access[s.id] ?? null })),
        local: staysHere(cfg),
        provider: cfg.info.label,
      };
    },

    chat_skills_save(access: unknown): { ok: boolean } {
      if (!access || typeof access !== "object" || Array.isArray(access)) throw new ApiError("Datos inválidos.");
      const known = new Set(app.skills().map((s) => s.id));
      const next = Object.entries(access).filter(([id, v]) => known.has(id) && (typeof v === "boolean" || v === "see")) as Array<[string, ChatPermission]>;
      const all = { ...AppConfig.get_chat_access(), ...Object.fromEntries(next) };
      AppConfig.set_chat_access(all);
      if (all.web !== true) endTask(app);
      return { ok: true };
    },

    /** May the chat ask to browse a whole task alone? With a value, it changes it. */
    chat_browse_alone(may?: unknown): boolean {
      if (may === undefined) return AppConfig.get_browse_alone();
      if (typeof may !== "boolean") throw new ApiError("Datos inválidos.");
      AppConfig.set_browse_alone(may);
      if (!may) endTask(app);
      return may;
    },

    /** What an answer brought by hand asks for, ready to be taken back to its chat. `talk`: the other answers of the conversation. */
    async chat_lookup(reply: unknown, own?: unknown, talk?: unknown): Promise<{ text: string }> {
      const task = taskIn(app, Array.isArray(talk) ? talk.filter((t): t is string => typeof t === "string").slice(-50) : []);
      return { text: (await answerLookups(app, typeof own === "string" ? own : undefined, String(reply ?? "").slice(0, 60_000), { task }))?.text ?? "" };
    },

    chat_actions_preview(refs: unknown): ChatCard[] {
      if (!Array.isArray(refs)) throw new ApiError("Datos inválidos.");
      const done = journal().of(app.root);
      return refs.slice(0, MAX_CARDS).map(refOf).map((r) => cardOf(r, done.get(r.key)));
    },

    /** Doing it twice does it once. */
    chat_action_apply(raw: unknown): ChatCard | Promise<ChatCard> {
      const ref = refOf(raw);
      free(ref.key);
      const log = journal();
      const done = log.of(app.root).get(ref.key);
      if (done?.state === "applied") return cardOf(ref, done);
      const skill = skillFor(ref.fence);
      const action = prepare(skill, ref);
      const vault = app.root;
      const { result, changes } = recordChanges(vault, skill.writes, () => action.run?.());
      return then(result, (data) => {
        const entry: JournalEntry = {
          key: ref.key, vault, skill: skill.id, state: "applied", at: Date.now(), title: action.title, lines: action.lines,
          ...(action.accept ? { accept: action.accept } : {}),
          ...(action.open ? { open: action.open } : action.page ? { page: true } : data === undefined ? { changes } : { data }),
        };
        try {
          log.save(entry);
        } catch (e) {
          // Without the note it could be applied again: better not done at all.
          if (data === undefined) revertChanges(vault, changes);
          else void skill.undo?.(data);
          throw e;
        }
        return cardOf(ref, entry);
      }, ref.key);
    },

    chat_action_undo(raw: unknown): ChatCard | Promise<ChatCard> {
      const ref = refOf(raw);
      free(ref.key);
      const log = journal();
      const done = log.of(app.root).get(ref.key);
      if (done?.state !== "applied") throw new ApiError("Esta tarjeta no está aplicada.");
      const skill = skillFor(ref.fence);
      let undoing: void | Promise<void> = undefined;
      if (done.data !== undefined) undoing = skill.undo?.(done.data);
      else if (done.changes) revertChanges(app.root, done.changes);
      else throw new ApiError("Pasó demasiado tiempo para deshacerlo desde aquí.");
      return then(undoing, () => {
        app.mgrs();
        const { changes: _c, data: _d, ...rest } = done;
        const entry: JournalEntry = { ...rest, state: "undone", at: Date.now() };
        log.save(entry);
        return cardOf(ref, entry);
      }, ref.key);
    },

    /** Not wanted. Discarding it again brings the proposal back. */
    chat_action_discard(raw: unknown, discard = true): ChatCard {
      const ref = refOf(raw);
      const log = journal();
      const done = log.of(app.root).get(ref.key);
      if (done?.state === "applied") throw new ApiError("Esta tarjeta ya está aplicada.");
      if (!discard) {
        log.forget(app.root, ref.key);
        return cardOf(ref, undefined);
      }
      const card = cardOf(ref, undefined);
      const entry: JournalEntry = { key: ref.key, vault: app.root, skill: card.moduleId, state: "discarded", at: Date.now(), title: card.title, lines: card.lines };
      log.save(entry);
      return cardOf(ref, entry);
    },
  };
}
