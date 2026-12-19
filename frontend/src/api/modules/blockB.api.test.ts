import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExerciseManager } from "../../core/exerciseManager.js";
import { HabitManager } from "../../core/habitManager.js";
import { SkillGymCustomBankStore } from "../../core/skillGymStore.js";
import { isGuardedMentorWrite } from "../mentorTestingGuard.js";
import { AppState } from "../appState.js";
import { calendarApi } from "./calendar.js";
import { goalsApi } from "./goals.js";
import { tasksApi } from "./tasks.js";

describe("Block B API, guard, and store regressions", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-block-b-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("blocks mutating validate and project note writes in Mentor Testing Mode while allowing reads", () => {
    expect(isGuardedMentorWrite("study_topic_regenerate_validate")).toBe(true);
    expect(isGuardedMentorWrite("study_curriculum_handoff_validate")).toBe(true);
    expect(isGuardedMentorWrite("study_curriculum_handoff_validate_all")).toBe(true);
    expect(isGuardedMentorWrite("projects_note_write")).toBe(true);
    expect(isGuardedMentorWrite("projects_note_create")).toBe(true);
    expect(isGuardedMentorWrite("projects_note_delete")).toBe(true);

    expect(isGuardedMentorWrite("projects_notes_list")).toBe(false);
    expect(isGuardedMentorWrite("projects_note_read")).toBe(false);
  });

  it("backs up corrupt HabitManager config, escapes day notes, and rejects invalid dates", () => {
    const hm = new HabitManager(tmpDir);
    fs.mkdirSync(path.dirname(hm._configPath), { recursive: true });
    fs.writeFileSync(hm._configPath, "{corrupt json", "utf-8");

    hm.habits();
    const base = path.basename(hm._configPath);
    const backups = fs.readdirSync(path.dirname(hm._configPath)).filter((f) => f.startsWith(`${base}.corrupt-`));
    expect(backups.length).toBe(1);

    const day = hm.getDay("2026-12-19");
    day.notes = 'He said "hi"\nnext line';
    hm.saveDay(day);
    const written = fs.readFileSync(path.join(hm.habitsDir, "2026", "12", "2026-12-19.md"), "utf-8");
    expect(written).toContain('notes: "He said \\"hi\\" next line"');

    expect(() => hm.getDay("../evil")).toThrow(/Invalid habit date/);
  });

  it("backs up corrupt ExerciseManager config, preserves empty array, and rejects invalid dates", () => {
    const em = new ExerciseManager(tmpDir);
    fs.mkdirSync(path.dirname(em._configPath), { recursive: true });
    fs.writeFileSync(em._configPath, "[broken", "utf-8");

    expect(em.exercises()).toEqual([]);
    const base = path.basename(em._configPath);
    const backups = fs.readdirSync(path.dirname(em._configPath)).filter((f) => f.startsWith(`${base}.corrupt-`));
    expect(backups.length).toBe(1);

    expect(() => em.getLog("bad-date")).toThrow(/Invalid exercise date/);
  });

  it("backs up corrupt SkillGymCustomBankStore JSON before overwriting", () => {
    const store = new SkillGymCustomBankStore(tmpDir);
    fs.mkdirSync(path.dirname(store.filePath), { recursive: true });
    fs.writeFileSync(store.filePath, "{bad", "utf-8");

    const next = store.add({ id: "ex_1", title: "One" });
    expect(next).toEqual([{ id: "ex_1", title: "One" }]);
    const backups = fs
      .readdirSync(path.dirname(store.filePath))
      .filter((f) => f.startsWith("skill_gym_custom_bank.json.corrupt-"));
    expect(backups.length).toBe(1);
  });

  it("strips task_ prefix in cal_delete", () => {
    const app = new AppState(tmpDir);
    const tApi = tasksApi(app);
    const cApi = calendarApi(app);
    const created = tApi.tasks_create({ title: "Temp task", due: "2026-12-19" }) as { id: string };
    expect(app.mgrs().tasks.get(created.id)).not.toBeNull();

    cApi.cal_delete({ kind: "task", id: `task_${created.id}` });
    expect(app.mgrs().tasks.get(created.id)).toBeNull();
  });

  it("preserves linked_folder and linked_notes on goals_create and goals_item_create", () => {
    const app = new AppState(tmpDir);
    const gApi = goalsApi(app);
    const g = gApi.goals_create({
      name: "Systems",
      linked_folder: "notes/systems",
      linked_notes: ["notes/systems/intro.md"],
    }) as Record<string, any>;

    expect(g.linked_folder).toBe("notes/systems");
    expect(g.linked_notes).toEqual(["notes/systems/intro.md"]);

    const item = gApi.goals_item_create(g.id, "Caching", "", {
      linked_folder: "notes/systems/cache",
      linked_notes: ["notes/systems/cache/lru.md"],
    }) as Record<string, any>;
    expect(item.linked_folder).toBe("notes/systems/cache");
    expect(item.linked_notes).toEqual(["notes/systems/cache/lru.md"]);
  });
});
