import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _setSettingsFileForTest, AppConfig } from "./appConfig";
import {
  isGuardedMentorWrite,
  MENTOR_TESTING_BLOCK_MESSAGE,
  wrapRegistryForMentorTesting,
} from "./mentorTestingGuard";

let tempDir = "";

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-mentor-testing-"));
  _setSettingsFileForTest(path.join(tempDir, "settings.json"));
});

afterEach(() => {
  _setSettingsFileForTest(null);
  if (tempDir) {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("mentorTestingGuard", () => {
  it("classifies read vs write methods accurately", () => {
    expect(isGuardedMentorWrite("mentor_plan_get")).toBe(false);
    expect(isGuardedMentorWrite("mentor_area_practice")).toBe(false);
    expect(isGuardedMentorWrite("atomic_scan")).toBe(false);
    expect(isGuardedMentorWrite("practice_load")).toBe(false);
    expect(isGuardedMentorWrite("notes_save")).toBe(false);

    expect(isGuardedMentorWrite("mentor_plan_change")).toBe(true);
    expect(isGuardedMentorWrite("mentor_area_kata_open")).toBe(true);
    expect(isGuardedMentorWrite("mentor_daily_repository_prepare")).toBe(true);
    expect(isGuardedMentorWrite("practice_grade")).toBe(true);
    expect(isGuardedMentorWrite("atomic_create_atom")).toBe(true);
    expect(isGuardedMentorWrite("atomic_portfolio_sync")).toBe(true);
    expect(isGuardedMentorWrite("pp_build")).toBe(true);
    expect(isGuardedMentorWrite("projects_file_write")).toBe(true);
  });

  it("blocks all Mentor/Practice writes and unlocks Daily Practice gate when testing mode is enabled", () => {
    const planChange = vi.fn(() => ({ ok: true }));
    const kataOpen = vi.fn(() => ({ rel: "kata.md" }));
    const practiceGrade = vi.fn(() => ({ score: 100 }));
    const saveDraft = vi.fn(() => ({ ok: true }));
    const atomicCreate = vi.fn(() => ({ ok: true }));
    const areaPractice = vi.fn(() => ({
      areas: [],
      foundation: { required: true, ready: false, total: 8, remaining: ["22.1"], reason: "Blocked" },
    }));
    const planGet = vi.fn(() => ({ id: "p1" }));

    const reg = wrapRegistryForMentorTesting({
      mentor_plan_change: planChange,
      mentor_area_kata_open: kataOpen,
      practice_grade: practiceGrade,
      practice_save_draft: saveDraft,
      atomic_create_atom: atomicCreate,
      mentor_area_practice: areaPractice,
      mentor_plan_get: planGet,
    });

    // Disabled by default: writes execute normally and foundation stays locked
    expect(AppConfig.get_mentor_testing_mode()).toBe(false);
    expect((reg.mentor_area_practice!() as { foundation: { ready: boolean } }).foundation.ready).toBe(false);
    expect(reg.mentor_plan_change!()).toEqual({ ok: true });
    expect(planChange).toHaveBeenCalledTimes(1);

    // Enable Mentor Testing Mode
    AppConfig.set_mentor_testing_mode(true);
    expect(AppConfig.get_mentor_testing_mode()).toBe(true);

    // Reads continue working, and foundation.ready is unlocked
    expect(reg.mentor_plan_get!()).toEqual({ id: "p1" });
    expect((reg.mentor_area_practice!() as { foundation: { ready: boolean } }).foundation.ready).toBe(true);

    // Draft auto-saves become silent no-ops without calling underlying writer
    expect(reg.practice_save_draft!()).toEqual({ ok: true, testingMode: true, saved: false });
    expect(saveDraft).not.toHaveBeenCalled();

    // All mutating calls throw and never execute underlying handlers
    expect(() => reg.mentor_plan_change!()).toThrow(MENTOR_TESTING_BLOCK_MESSAGE);
    expect(() => reg.mentor_area_kata_open!()).toThrow(MENTOR_TESTING_BLOCK_MESSAGE);
    expect(() => reg.practice_grade!()).toThrow(MENTOR_TESTING_BLOCK_MESSAGE);
    expect(() => reg.atomic_create_atom!()).toThrow(MENTOR_TESTING_BLOCK_MESSAGE);
    expect(planChange).toHaveBeenCalledTimes(1);
    expect(kataOpen).not.toHaveBeenCalled();
    expect(practiceGrade).not.toHaveBeenCalled();
    expect(atomicCreate).not.toHaveBeenCalled();
  });
});
