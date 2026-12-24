// What the chat's cards did, on this computer: whether each one was applied, discarded or undone, and what is
// needed to undo it. A card that was applied stays applied when its conversation is opened again.

import type { ChatPlace } from "../lib/chatActions.js";
import type { FileChange } from "./changeSet.js";
import { loadJson, writeJson } from "./store.js";

export interface JournalEntry {
  key: string;
  vault: string;
  /** Module that did it. */
  skill: string;
  state: "applied" | "discarded" | "undone";
  at: number;
  title: string;
  lines: Array<[string, string]>;
  changes?: FileChange[];
  data?: unknown;
  open?: ChatPlace;
  page?: true;
  /** What its button said, when it was not the usual. */
  accept?: string;
}

/** Older ones keep their state but can no longer be undone. */
const UNDOABLE = 300;
const REMEMBERED = 5000;

export class ActionJournal {
  constructor(private readonly file: string) {}

  private all(): JournalEntry[] {
    const list = loadJson<{ entries?: unknown }>(this.file)?.entries;
    return Array.isArray(list) ? list.filter((e): e is JournalEntry => Boolean(e) && typeof e === "object" && typeof (e as JournalEntry).key === "string") : [];
  }

  /** The entries of a vault, by the key of their card. */
  of(vault: string): Map<string, JournalEntry> {
    return new Map(this.all().filter((e) => e.vault === vault).map((e) => [e.key, e]));
  }

  save(full: JournalEntry): void {
    // Once decided, the beginning is enough; an address stays whole.
    const entry: JournalEntry = full.open ? full : { ...full, lines: full.lines.map(([l, v]) => [l, v.length > 400 ? `${v.slice(0, 400)}…` : v]) };
    const rest = this.all().filter((e) => e.key !== entry.key || e.vault !== entry.vault);
    const entries = [...rest, entry].slice(-REMEMBERED);
    writeJson(this.file, {
      entries: entries.map((e, i) => {
        if (i >= entries.length - UNDOABLE) return e;
        const { changes: _c, data: _d, ...kept } = e;
        return kept;
      }),
    });
  }

  forget(vault: string, key: string): void {
    writeJson(this.file, { entries: this.all().filter((e) => e.key !== key || e.vault !== vault) });
  }
}
