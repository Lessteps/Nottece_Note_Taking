import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AppConfig,
  DEFAULT_RENDERING,
  _setSettingsFileForTest,
} from "./appConfig";

describe("AppConfig rendering settings", () => {
  let tmpDir: string;
  let tmpFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_config_test_"));
    tmpFile = path.join(tmpDir, "settings.json");
    _setSettingsFileForTest(tmpFile);
  });

  afterEach(() => {
    _setSettingsFileForTest(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns default rendering settings when empty", () => {
    const r = AppConfig.get_rendering();
    expect(r).toEqual(DEFAULT_RENDERING);
    expect(r.mode).toBe("auto");
    expect(r.angle).toBe("default");
    expect(r.liteEffects).toBe(false);
    expect(r.reduceMotion).toBe(false);
  });

  it("persists and reads back partial updates", () => {
    const updated = AppConfig.set_rendering({ mode: "software", liteEffects: true });
    expect(updated.mode).toBe("software");
    expect(updated.liteEffects).toBe(true);
    expect(updated.angle).toBe("default");
    expect(updated.reduceMotion).toBe(false);

    const reloaded = AppConfig.get_rendering();
    expect(reloaded).toEqual(updated);
  });

  it("clamps invalid enum values to previous or default", () => {
    // @ts-expect-error test invalid mode
    AppConfig.set_rendering({ mode: "invalid_mode", angle: "invalid_angle" });
    const r = AppConfig.get_rendering();
    expect(r.mode).toBe("auto");
    expect(r.angle).toBe("default");
  });
});

describe("AppConfig settings file safety", () => {
  let tmpDir: string;
  let tmpFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_config_safe_"));
    tmpFile = path.join(tmpDir, "settings.json");
    _setSettingsFileForTest(tmpFile);
  });

  afterEach(() => {
    _setSettingsFileForTest(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it.runIf(process.platform !== "win32")("saves through a temporary file and keeps the other settings", () => {
    fs.writeFileSync(tmpFile, JSON.stringify({ active_vault: "/v", theme: "dark" }));
    const before = fs.statSync(tmpFile).ino;
    AppConfig.set_theme("light");
    expect(fs.statSync(tmpFile).ino).not.toBe(before);
    expect(JSON.parse(fs.readFileSync(tmpFile, "utf-8"))).toEqual({ active_vault: "/v", theme: "light" });
    expect(fs.readdirSync(tmpDir)).toEqual(["settings.json"]);
  });

  it("moves an unreadable settings file aside instead of overwriting it", () => {
    fs.writeFileSync(tmpFile, '{"active_vault": "/v", "ai": {"api_key": "k"');
    AppConfig.set_theme("light");
    const backups = fs.readdirSync(tmpDir).filter((f) => f.startsWith("settings.json.corrupt-"));
    expect(backups).toHaveLength(1);
    expect(fs.readFileSync(path.join(tmpDir, backups[0]!), "utf-8")).toBe('{"active_vault": "/v", "ai": {"api_key": "k"');
    expect(JSON.parse(fs.readFileSync(tmpFile, "utf-8"))).toEqual({ theme: "light" });
  });

  it("only reading an unreadable settings file changes nothing on disk", () => {
    fs.writeFileSync(tmpFile, "{broken");
    expect(AppConfig.get_theme()).toBe("dark");
    expect(fs.readdirSync(tmpDir)).toEqual(["settings.json"]);
    expect(fs.readFileSync(tmpFile, "utf-8")).toBe("{broken");
  });

  it.runIf(process.platform !== "win32")("writes settings.json with 0600 permissions", () => {
    AppConfig.set_ai_config({ provider: "openai", api_key: "sk-secret" });
    const mode = fs.statSync(tmpFile).mode & 0o777;
    expect(mode).toBe(0o600);
  });
});
