import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppState } from "../appState.js";
import { atomicApi } from "./atomic.js";
import { exerciseApi } from "./exercise.js";
import { ladderApi } from "./ladder.js";
import { mentorPlanFoldersApi } from "./mentorPlanFolders.js";
import { skillGymApi } from "./skillGym.js";
import { sanitizeFolderSegment } from "../../core/atomic/atomicScaffold.js";
import { atomicTargetPaths } from "../../lib/atomicPrompt.js";

describe("Block A security & detached IPC regression tests", () => {
  let root: string;
  let outside: string;
  let app: AppState;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv_blocka_vault_"));
    outside = fs.mkdtempSync(path.join(os.tmpdir(), "nv_blocka_outside_"));
    app = new AppState(root);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it("hardens sanitizeFolderSegment and atomicTargetPaths against traversal and reserved names", () => {
    expect(sanitizeFolderSegment(".")).toBe("");
    expect(sanitizeFolderSegment("..")).toBe("");
    expect(sanitizeFolderSegment("CON")).toBe("");
    expect(sanitizeFolderSegment("nul.txt")).toBe("");
    expect(sanitizeFolderSegment("foo... ")).toBe("foo");
    expect(sanitizeFolderSegment("Phase/1")).toBe("Phase1");

    const p = atomicTargetPaths({
      space: "../../etc",
      area: "..",
      phaseOrder: 1,
      phaseTitle: "Intro",
      atomOrder: 1,
      title: "Vars",
    });
    expect(p.phaseFolder).not.toContain("..");
    expect(p.atomFolder).not.toContain("..");
  });

  it("rejects path traversal across Atomic endpoints", async () => {
    const api = atomicApi(app);
    expect(() => api.atomic_scan({ space: "../outside" })).toThrow(/Invalid space name/i);
    expect(() => api.atomic_create_phase({ space: "../outside", area: "JS", title: "Basics" })).toThrow(/Invalid space name/i);
    expect(() => api.atomic_create_phase({ space: "Programación", area: "..", title: "Basics" })).toThrow(/required/i);
    await expect(
      api.atomic_remediation_create({
        atomFolder: "../" + path.basename(outside),
        atomTitle: "X",
        area: "JS",
        phaseId: "p1",
        errorIds: [],
        via: "paste",
        jsonText: "{}",
      }),
    ).rejects.toThrow(/vault/i);
    await expect(
      api.atomic_mastery_create({
        atomFolder: "../" + path.basename(outside),
        atomTitle: "X",
        area: "JS",
        phaseId: "p1",
        phaseTitle: "P1",
        via: "paste",
        jsonText: "{}",
      }),
    ).rejects.toThrow(/vault/i);
  });

  it("runs atomic_portfolio_sync detached without `this` TypeError and blocks untrusted/root targetDir", async () => {
    const { atomic_portfolio_sync } = atomicApi(app);
    const res = await atomic_portfolio_sync({ space: "Programación", push: false });
    expect(res.ok).toBe(true);

    app.window = {};
    await expect(atomic_portfolio_sync({ targetDir: outside, push: false })).rejects.toThrow(/vault|folder picker/i);
    await expect(atomic_portfolio_sync({ targetDir: path.parse(root).root, push: false })).rejects.toThrow(/root/i);
  });

  it.skipIf(process.platform === "win32")("portfolio publish does not run hooks or fsmonitor planted in the vault's .git", async () => {
    const { execFileSync } = await import("node:child_process");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
    git("init", "-q");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "T");
    const planted = path.join(outside, "planted.sh");
    fs.writeFileSync(planted, `#!/bin/sh\necho "$0" >> "${path.join(outside, "ran")}"\nexit 0\n`, { mode: 0o755 });
    fs.copyFileSync(planted, path.join(root, ".git", "hooks", "pre-commit"));
    fs.chmodSync(path.join(root, ".git", "hooks", "pre-commit"), 0o755);
    git("config", "core.fsmonitor", planted);

    const res = await atomicApi(app).atomic_portfolio_sync({ space: "Programación", push: true });

    expect(res.committed).toBe(true);
    expect(fs.existsSync(path.join(outside, "ran"))).toBe(false);
  });

  it("calls detached ladder_give_up and mentor_plan_folder_sync without `this` TypeError", async () => {
    const { ladder_give_up } = ladderApi(app);
    // Should fail with normal ApiError (missing note), NOT TypeError on undefined `this`
    await expect(async () => {
      ladder_give_up("nonexistent.md", 1, {});
    }).rejects.not.toThrow(TypeError);

    const { mentor_plan_folder_sync } = mentorPlanFoldersApi(app);
    expect(() => mentor_plan_folder_sync({ planId: "missing" })).not.toThrow(TypeError);
  });

  it("blocks serving or opening out-of-vault videos via exerciseApi", async () => {
    const outsideVideo = path.join(outside, "secret.mp4");
    fs.writeFileSync(outsideVideo, "fake-video-bytes");
    const ex = exerciseApi(app);
    const saved = ex.ex_save("", { name: "Test", day: "lunes", video_path: outsideVideo }) as { id: string };
    await expect(ex.ex_video_url(saved.id)).rejects.toThrow(/No se encontró el video|dentro del vault/i);
    expect(() => ex.ex_open_video(saved.id)).toThrow(/No se encontró el video|dentro del vault/i);
  });

  it("executes skill_gym_logic_run inside an isolated worker_threads VM with timeout", async () => {
    const { skill_gym_logic_run } = skillGymApi(app);

    const ok = await skill_gym_logic_run({
      userCode: "function solve(a, b) { return a + b; }",
      fnName: "solve",
      args: [19, 23],
    });
    expect(ok).toEqual({ ok: true, value: 42 });

    const badName = await skill_gym_logic_run({
      userCode: "function solve() { return 1; }",
      fnName: "solve; process.exit(1)",
      args: [],
    });
    expect(badName.ok).toBe(false);
    expect(badName.error).toMatch(/invalid function name/i);

    const isolated = await skill_gym_logic_run({
      userCode: 'function solve() { return typeof process === "undefined" && typeof require === "undefined"; }',
      fnName: "solve",
      args: [],
    });
    expect(isolated).toEqual({ ok: true, value: true });

    const loop = await skill_gym_logic_run({
      userCode: "function solve() { while (true) {} }",
      fnName: "solve",
      args: [],
    });
    expect(loop.ok).toBe(false);
    expect(loop.error).toMatch(/timed out|execution timed out/i);
  }, 10_000);
});
