// The chat's cards: what each proposal would do, doing it, taking it back, and which modules the chat may see.
// The modules are the installed ones: each brings its skill (see core/assistantSkill.ts).

import { ActionJournal, type JournalEntry } from "../../core/actionJournal.js";
import { AIConfig, LM_STUDIO, OLLAMA } from "../../core/aiClient.js";
import { askFence, type AssistantSkill, type Proposal } from "../../core/assistantSkill.js";
import { recordChanges, revertChanges } from "../../core/changeSet.js";
import { ApiError } from "../../core/errors.js";
import type { ChatCard, ChatCardRef, ChatSkill } from "../../lib/chatActions.js";
import { AppConfig } from "../appConfig.js";
import { answerLookups } from "../chatLookups.js";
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
  const journal = (): ActionJournal => new ActionJournal(AppConfig.get_chat_actions_file());

  const refOf = (raw: unknown): ChatCardRef => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ChatCardRef>;
    const key = String(r.key ?? "");
    if (!key || key.length > 200) throw new ApiError("Tarjeta inválida.");
    return { key, fence: String(r.fence ?? ""), body: String(r.body ?? "").slice(0, 60_000) };
  };

  const skillFor = (fence: string): AssistantSkill => {
    const skill = app.skills().find((s) => s.fence === fence);
    if (!skill) throw new ApiError("El módulo de esta propuesta no está instalado.");
    return skill;
  };

  const prepare = (skill: AssistantSkill, body: string) => {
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
      return { key: ref.key, ...module, state: done.state, title: done.title, lines: done.lines, undoable };
    }
    try {
      const { title, lines, danger } = prepare(skillFor(ref.fence), ref.body);
      return { key: ref.key, ...module, state: "ready", title, lines, ...(danger ? { danger } : {}) };
    } catch (e) {
      return { key: ref.key, ...module, state: "blocked", title: "No se puede aplicar", lines: [], error: isApiError(e) ? e.message : "No se entendió la propuesta." };
    }
  };

  return {
    /** The installed modules the chat can work with, and whether the person lets it. */
    chat_skills(): { skills: ChatSkill[]; local: boolean; provider: string } {
      const access = AppConfig.get_chat_access();
      const cfg = AIConfig.fromDict(AppConfig.get_ai_config());
      return {
        skills: app.skills().map((s) => ({ id: s.id, name: s.name, asks: askFence(s), allowed: access[s.id] ?? null })),
        local: staysHere(cfg),
        provider: cfg.info.label,
      };
    },

    chat_skills_save(access: unknown): { ok: boolean } {
      if (!access || typeof access !== "object" || Array.isArray(access)) throw new ApiError("Datos inválidos.");
      const known = new Set(app.skills().map((s) => s.id));
      const next = Object.entries(access).filter(([id, v]) => known.has(id) && typeof v === "boolean") as Array<[string, boolean]>;
      AppConfig.set_chat_access({ ...AppConfig.get_chat_access(), ...Object.fromEntries(next) });
      return { ok: true };
    },

    /** What an answer brought by hand asks for, ready to be taken back to its chat. */
    async chat_lookup(reply: unknown, own?: unknown): Promise<{ text: string }> {
      return { text: (await answerLookups(app, typeof own === "string" ? own : undefined, String(reply ?? "").slice(0, 60_000)))?.text ?? "" };
    },

    chat_actions_preview(refs: unknown): ChatCard[] {
      if (!Array.isArray(refs)) throw new ApiError("Datos inválidos.");
      const done = journal().of(app.root);
      return refs.slice(0, MAX_CARDS).map(refOf).map((r) => cardOf(r, done.get(r.key)));
    },

    /** Doing it twice does it once. */
    chat_action_apply(raw: unknown): ChatCard {
      const ref = refOf(raw);
      const log = journal();
      const done = log.of(app.root).get(ref.key);
      if (done?.state === "applied") return cardOf(ref, done);
      const skill = skillFor(ref.fence);
      const action = prepare(skill, ref.body);
      const { result, changes } = recordChanges(app.root, skill.writes, action.run);
      const entry: JournalEntry = {
        key: ref.key, vault: app.root, skill: skill.id, state: "applied", at: Date.now(), title: action.title, lines: action.lines,
        ...(result === undefined ? { changes } : { data: result }),
      };
      try {
        log.save(entry);
      } catch (e) {
        // Without the note it could be applied again: better not done at all.
        if (result === undefined) revertChanges(app.root, changes);
        else skill.undo?.(result);
        throw e;
      }
      return cardOf(ref, entry);
    },

    chat_action_undo(raw: unknown): ChatCard {
      const ref = refOf(raw);
      const log = journal();
      const done = log.of(app.root).get(ref.key);
      if (done?.state !== "applied") throw new ApiError("Esta tarjeta no está aplicada.");
      const skill = skillFor(ref.fence);
      if (done.data !== undefined) skill.undo?.(done.data);
      else if (done.changes) revertChanges(app.root, done.changes);
      else throw new ApiError("Pasó demasiado tiempo para deshacerlo desde aquí.");
      app.mgrs();
      const { changes: _c, data: _d, ...rest } = done;
      const entry: JournalEntry = { ...rest, state: "undone", at: Date.now() };
      log.save(entry);
      return cardOf(ref, entry);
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
