/** Protect existing practice work when replacing generated exercise files. */
import * as fs from "node:fs";
import { PracticeAttemptStore } from "./attempts.js";
import { parseExercise } from "./exerciseNote.js";
import { pendingForNote } from "./handoff.js";

/** If a file or its saved history is unreadable, keep it rather than risking a user's work. */
export function exerciseHasUserWork(vault: string, file: string): boolean {
  try {
    const note = parseExercise(fs.readFileSync(file, "utf8"), file);
    if (!note.note_id) return true;
    const store = new PracticeAttemptStore(vault);
    const historyFile = store._path(note.note_id);
    if (fs.existsSync(historyFile)) {
      const data: unknown = JSON.parse(fs.readFileSync(historyFile, "utf8"));
      if (!data || typeof data !== "object" || Array.isArray(data)) return true;
      const record = data as Record<string, unknown>;
      if (record.attempts !== undefined && !Array.isArray(record.attempts)) return true;
      if (Array.isArray(record.attempts) && record.attempts.length > 0) return true;
      if (typeof record.draft === "string" && record.draft.trim()) return true;
    }
    return pendingForNote(vault, note.note_id).length > 0;
  } catch {
    return true;
  }
}
