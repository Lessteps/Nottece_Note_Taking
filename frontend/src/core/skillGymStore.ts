/**
 * Append-only JSONL Event Store for Skill Gym v3.1.
 * Persists immutable events to `<vaultRoot>/.notevault/estudio/skill_gym_events.jsonl`.
 * Strictly zero-write when Mentor Testing Mode is enabled.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { writeText } from "./store";

export interface RawGymEvent {
  id: string;
  type:
    | "attempt_recorded"
    | "xp_awarded"
    | "error_opened"
    | "error_resolved"
    | "review_completed"
    | "placement_completed"
    | "phase_exam_completed"
    | "certification_issued"
    | "freeze_used";
  at: string;
  payload: Record<string, unknown>;
}

export class SkillGymEventStore {
  readonly filePath: string;

  constructor(vaultRoot: string) {
    this.filePath = path.join(vaultRoot, ".notevault", "estudio", "skill_gym_events.jsonl");
  }

  readAll(): RawGymEvent[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const out: RawGymEvent[] = [];
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as RawGymEvent;
          if (parsed && typeof parsed.type === "string" && typeof parsed.at === "string") {
            out.push(parsed);
          }
        } catch {
          /* skip malformed trailing line cleanly */
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  append(event: RawGymEvent): RawGymEvent {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const line = `${JSON.stringify(event)}\n`;
    fs.appendFileSync(this.filePath, line, "utf-8");
    return event;
  }
}

export class SkillGymCustomBankStore {
  readonly filePath: string;

  constructor(vaultRoot: string) {
    this.filePath = path.join(vaultRoot, ".notevault", "estudio", "skill_gym_custom_bank.json");
  }

  readAll(): Record<string, unknown>[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf-8"));
      return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
    } catch {
      return [];
    }
  }

  add(exercise: Record<string, unknown>): Record<string, unknown>[] {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    let cur: Record<string, unknown>[] = [];
    if (fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf-8"));
        if (Array.isArray(parsed)) {
          cur = parsed as Record<string, unknown>[];
        } else {
          throw new Error("Custom bank is not an array");
        }
      } catch {
        try {
          fs.copyFileSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`);
        } catch {
          // ignore backup errors
        }
        cur = [];
      }
    }
    const id = String(exercise.id ?? "");
    const next = cur.some((e) => String(e.id ?? "") === id) ? cur : [exercise, ...cur];
    writeText(this.filePath, JSON.stringify(next, null, 2));
    return next;
  }
}
