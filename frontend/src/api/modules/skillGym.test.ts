import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StudyErrorManager } from "../../core/studyErrorManager.js";
import { _setSettingsFileForTest, AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";
import { skillGymApi } from "./skillGym.js";

describe("skillGymApi", () => {
  let tmpDir = "";
  let app: AppState;
  let api: ReturnType<typeof skillGymApi>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-skillgym-api-"));
    _setSettingsFileForTest(path.join(tmpDir, "settings.json"));
    app = new AppState(tmpDir);
    api = skillGymApi(app);
  });

  afterEach(() => {
    _setSettingsFileForTest(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("appends and reads JSONL events while skipping malformed trailing lines", () => {
    const ev = {
      id: "ev_1",
      type: "attempt_recorded" as const,
      at: "2026-12-19T10:00:00.000Z",
      payload: { skillId: "db.sql.select_where", deterministicPassed: true },
    };
    const res = api.skill_gym_event_append(ev);
    expect(res.ok).toBe(true);
    expect(res.skipped).toBeUndefined();

    const storeFile = path.join(tmpDir, ".notevault", "estudio", "skill_gym_events.jsonl");
    fs.appendFileSync(storeFile, "{corrupt trailing line\n", "utf-8");

    const all = api.skill_gym_events_read().events;
    expect(all).toHaveLength(1);
    expect(all[0]?.id).toBe("ev_1");
  });

  it("adds and deduplicates custom bank exercises by id", () => {
    expect(api.skill_gym_custom_bank_read().exercises).toEqual([]);
    api.skill_gym_custom_bank_add({ id: "custom_1", title: "First" });
    api.skill_gym_custom_bank_add({ id: "custom_1", title: "Duplicate" });
    api.skill_gym_custom_bank_add({ id: "custom_2", title: "Second" });

    const list = api.skill_gym_custom_bank_read().exercises;
    expect(list.map((e) => e.id)).toEqual(["custom_2", "custom_1"]);
  });

  it("records, filters out non-programming errors, and resolves errors", () => {
    const errMgr = new StudyErrorManager(tmpDir);
    errMgr.recordError("conceptual", "mathematics", "derivatives", "wrong", { explanation: "math err" });
    errMgr.recordError("conceptual", "english", "phrasal verbs", "wrong", { explanation: "eng err" });

    const saved = api.skill_gym_record_error({
      category: "implementation",
      discipline: "databases",
      skill: "db.sql.select_where",
      topic: "WHERE clause",
      wrongAnswer: "SELECT * FROM t",
      explanation: "Missing filter",
      fix: "Add WHERE",
    });
    expect(saved.ok).toBe(true);
    expect(saved.error?.blocksPromotion).toBe(true);

    const openErrors = api.skill_gym_errors().errors;
    expect(openErrors).toHaveLength(1);
    expect(openErrors[0]?.skill).toBe("db.sql.select_where");

    api.skill_gym_resolve_error(saved.error!.id);
    expect(api.skill_gym_errors().errors).toHaveLength(0);
  });

  it("performs zero disk writes when Mentor Testing Mode is enabled", () => {
    AppConfig.set_mentor_testing_mode(true);
    expect(
      api.skill_gym_event_append({
        id: "ev_skip",
        type: "attempt_recorded",
        at: "2026-12-19T10:00:00.000Z",
        payload: {},
      }),
    ).toMatchObject({ ok: true, skipped: true });
    expect(api.skill_gym_custom_bank_add({ id: "c_skip", title: "Skip" })).toEqual({ ok: true, skipped: true });
    expect(
      api.skill_gym_record_error({
        discipline: "databases",
        skill: "db.sql.select_where",
        topic: "Skip",
        wrongAnswer: "bad",
        explanation: "bad",
      }),
    ).toEqual({ ok: true, skipped: true });
    expect(api.skill_gym_resolve_error("any")).toEqual({ ok: true, skipped: true });

    expect(api.skill_gym_events_read().events).toEqual([]);
    expect(api.skill_gym_custom_bank_read().exercises).toEqual([]);
    expect(api.skill_gym_errors().errors).toEqual([]);
  });
  describe("skill_gym_logic_run sandbox", () => {
    const run = (userCode: string, args: unknown[] = []) => api.skill_gym_logic_run({ userCode, fnName: "solve", args });

    it("runs ordinary exercise code and returns its value", async () => {
      const res = await run("function solve(xs) { const m = new Map(); xs.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1)); return Object.keys(Object.fromEntries(m)).map(Number).sort((a, b) => a - b); }", [[3, 1, 3, 2]]);
      expect(res).toEqual({ ok: true, value: [1, 2, 3] });
    });

    it("reports a missing function", async () => {
      const res = await run("function other() { return 1; }");
      expect(res).toEqual({ ok: false, error: "Required function `solve(...)` was not found." });
    });

    // Each vector reaches the host Function constructor when a host object leaks into the context;
    // from there `process` gives child_process. Escaping returns "function".
    const vectors: Array<[string, string, unknown[]]> = [
      ["the Object global", "function solve() { return Object.constructor('return typeof process.getBuiltinModule')(); }", []],
      ["the Math global", "function solve() { return Math.constructor.constructor('return typeof process.getBuiltinModule')(); }", []],
      ["the JSON global", "function solve() { return JSON.constructor.constructor('return typeof process.getBuiltinModule')(); }", []],
      ["the arguments", "function solve(a) { return a.constructor.constructor('return typeof process.getBuiltinModule')(); }", [[1]]],
      ["an object argument", "function solve(o) { return o.constructor.constructor('return typeof process.getBuiltinModule')(); }", [{ a: 1 }]],
      ["the global object", "function solve() { return globalThis.constructor.constructor('return typeof process.getBuiltinModule')(); }", []],
      ["a caught error", "function solve() { try { null.x; } catch (e) { return e.constructor.constructor('return typeof process.getBuiltinModule')(); } }", []],
      ["the key the host passes to toJSON", "function solve() { return { toJSON(k) { return k.constructor.constructor('return typeof process.getBuiltinModule')(); } }; }", []],
    ];
    it.each(vectors)("does not reach the host through %s", async (_name, code, args) => {
      const res = await run(code, args);
      expect(res.value).not.toBe("function");
      expect(res.error ?? "").not.toMatch(/process/);
    });

    it("hands no host function to a stack trace", async () => {
      const res = await run("function solve() { const out = []; Error.prepareStackTrace = (e, cs) => { cs.forEach((c) => out.push(typeof c.getThis(), typeof c.getFunction())); return ''; }; try { null.x; } catch (e) { e.stack; } return out; }");
      expect(res.ok).toBe(true);
      expect(new Set(res.value as string[])).toEqual(new Set(["undefined"]));
    });

    it.each([
      ["a sync loop", "function solve() { while (true) {} }"],
      ["a microtask loop", "function solve() { Promise.resolve().then(function l() { Promise.resolve().then(l); }); return 1; }"],
      ["a loop in toJSON, run by the host", "function solve() { return { toJSON() { while (true) {} } }; }"],
      ["a loop in the error message getter", "function solve() { throw { get message() { while (true) {} } }; }"],
      ["an allocation loop", "function solve() { const keep = []; while (true) keep.push(new Array(1e6).fill(1)); }"],
    ])("stops %s with an error", async (_name, code) => {
      const started = Date.now();
      const res = await run(code);
      expect(res.ok).toBe(false);
      expect(Date.now() - started).toBeLessThan(4000);
    }, 10000);
  });
});
