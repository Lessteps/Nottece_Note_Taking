import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AppConfig,
  DEFAULT_RENDERING,
  _setSafeStorageForTest,
  _setSettingsFileForTest,
} from "./appConfig";
import { linuxPasswordStore } from "../../electron/passwordStore";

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

describe("AppConfig AI key at rest", () => {
  let tmpDir: string;
  let tmpFile: string;
  // Reversible stand-in for Electron's safeStorage.
  const fakeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(`enc:${plain}`),
    decryptString: (buf: Buffer) => buf.toString().replace(/^enc:/, ""),
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_config_key_"));
    tmpFile = path.join(tmpDir, "settings.json");
    _setSettingsFileForTest(tmpFile);
  });

  afterEach(() => {
    _setSafeStorageForTest(undefined);
    _setSettingsFileForTest(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("encrypts a key left in plain text once secure storage is available", () => {
    fs.writeFileSync(tmpFile, JSON.stringify({ theme: "dark", ai: { provider: "openai", api_key: "sk-old" } }));
    _setSafeStorageForTest(fakeStorage);

    expect(AppConfig.get_ai_config()).toMatchObject({ provider: "openai", api_key: "sk-old" });

    const stored = JSON.parse(fs.readFileSync(tmpFile, "utf-8"));
    expect(stored.ai.api_key).toBeUndefined();
    expect(Buffer.from(stored.ai.api_key_enc, "base64").toString()).toBe("enc:sk-old");
    expect(stored.theme).toBe("dark");
    expect(AppConfig.get_ai_config()).toMatchObject({ api_key: "sk-old" });
  });

  const A = "https://api.openai.com";
  const onDisk = () => fs.readFileSync(tmpFile, "utf-8");

  it("keeps one encrypted key per provider and address", () => {
    _setSafeStorageForTest(fakeStorage);
    AppConfig.set_ai_key("openai", A, "sk-1");
    AppConfig.set_ai_key("openai", "https://proxy.example", "sk-2");
    AppConfig.set_ai_key("deepseek", A, "sk-3");
    expect(onDisk()).not.toMatch(/sk-[123]/);
    expect(AppConfig.get_ai_key("openai", A)).toBe("sk-1");
    expect(AppConfig.get_ai_key("openai", "https://proxy.example")).toBe("sk-2");
    expect(AppConfig.get_ai_key("openai", "https://other.example")).toBe("");
    AppConfig.delete_ai_key("openai", A);
    expect(AppConfig.get_ai_key("openai", A)).toBe("");
    expect(AppConfig.get_ai_key("deepseek", A)).toBe("sk-3");
  });

  it("a key that cannot be read now is still there when it can", () => {
    _setSafeStorageForTest(fakeStorage);
    AppConfig.set_ai_key("openai", A, "sk-1");
    _setSafeStorageForTest({ ...fakeStorage, decryptString: () => { throw new Error("locked"); } });
    expect(AppConfig.get_ai_key("openai", A)).toBe("");
    _setSafeStorageForTest(null);
    expect(AppConfig.get_ai_key("openai", A)).toBe("");
    _setSafeStorageForTest(fakeStorage);
    expect(AppConfig.get_ai_key("openai", A)).toBe("sk-1");
  });

  it("encrypts a key that had to be saved in plain text, once it can", () => {
    _setSafeStorageForTest(null);
    AppConfig.set_ai_key("openai", A, "sk-plain");
    expect(onDisk()).toContain("sk-plain");
    _setSafeStorageForTest(fakeStorage);
    expect(AppConfig.get_ai_key("openai", A)).toBe("sk-plain");
    expect(onDisk()).not.toContain("sk-plain");
    expect(AppConfig.get_ai_key("openai", A)).toBe("sk-plain");
  });

  it("ignores saved providers it cannot read", () => {
    fs.writeFileSync(tmpFile, JSON.stringify({ ai_profiles: { openai: "x", gemini: { model: 3 } }, ai_keys: [] }));
    expect(AppConfig.get_ai_profiles()).toEqual({ gemini: { base_url: "", model: "" } });
    expect(AppConfig.get_ai_key("openai", A)).toBe("");
    fs.writeFileSync(tmpFile, JSON.stringify({ ai_profiles: [] }));
    expect(AppConfig.get_ai_profiles()).toEqual({});
  });

  it("keeps a plain-text key as it is when there is no secure storage", () => {
    fs.writeFileSync(tmpFile, JSON.stringify({ ai: { provider: "openai", api_key: "sk-old" } }));
    _setSafeStorageForTest(null);

    expect(AppConfig.get_ai_config()).toMatchObject({ api_key: "sk-old" });
    expect(JSON.parse(fs.readFileSync(tmpFile, "utf-8")).ai).toEqual({ provider: "openai", api_key: "sk-old" });
  });
});

describe("linuxPasswordStore", () => {
  it("asks for libsecret on Linux desktops Electron would leave on plain text", () => {
    expect(linuxPasswordStore("linux", { XDG_CURRENT_DESKTOP: "Hyprland" }, false)).toBe("gnome-libsecret");
    expect(linuxPasswordStore("linux", { XDG_CURRENT_DESKTOP: "sway" }, false)).toBe("gnome-libsecret");
    expect(linuxPasswordStore("linux", {}, false)).toBe("gnome-libsecret");
  });

  it("leaves KDE, other platforms and an explicit --password-store alone", () => {
    expect(linuxPasswordStore("linux", { XDG_CURRENT_DESKTOP: "KDE" }, false)).toBeNull();
    expect(linuxPasswordStore("linux", { XDG_CURRENT_DESKTOP: "Hyprland" }, true)).toBeNull();
    expect(linuxPasswordStore("win32", {}, false)).toBeNull();
    expect(linuxPasswordStore("darwin", {}, false)).toBeNull();
  });
});

describe("AppConfig trusted paths are bound to their vault", () => {
  let tmpDir: string;
  let tmpFile: string;
  const vaultA = path.resolve("/vaults/a");
  const vaultB = path.resolve("/vaults/b");
  const folder = path.resolve("/home/me/code/site");
  const file = path.resolve("/home/me/media/talk.mp4");

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_config_trust_"));
    tmpFile = path.join(tmpDir, "settings.json");
    _setSettingsFileForTest(tmpFile);
  });

  afterEach(() => {
    _setSettingsFileForTest(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("trusts a folder or file only for the vault that trusted it", () => {
    AppConfig.add_trusted_folder(folder, vaultA);
    AppConfig.add_trusted_file(file, vaultA);

    expect(AppConfig.is_trusted_folder(folder, vaultA)).toBe(true);
    expect(AppConfig.is_trusted_file(file, vaultA)).toBe(true);
    expect(AppConfig.is_trusted_folder(folder, vaultB)).toBe(false);
    expect(AppConfig.is_trusted_file(file, vaultB)).toBe(false);
    expect(AppConfig.is_trusted_folder(path.join(folder, "sub"), vaultA)).toBe(false);

    AppConfig.add_trusted_folder(folder, vaultB);
    expect(AppConfig.is_trusted_folder(folder, vaultB)).toBe(true);
    AppConfig.add_trusted_folder(folder, vaultA);
    expect(JSON.parse(fs.readFileSync(tmpFile, "utf-8")).trusted_folders).toHaveLength(2);
  });

  it("binds entries saved before, without a vault, to the vault active when it upgrades", () => {
    fs.writeFileSync(tmpFile, JSON.stringify({ active_vault: vaultA, trusted_folders: [folder], trusted_files: [file] }));

    expect(AppConfig.is_trusted_folder(folder, vaultA)).toBe(true);
    expect(AppConfig.is_trusted_file(file, vaultA)).toBe(true);
    expect(AppConfig.is_trusted_folder(folder, vaultB)).toBe(false);

    // The binding is saved: switching vault later does not carry the old trust along.
    AppConfig.set_active_vault(vaultB);
    expect(AppConfig.is_trusted_folder(folder, vaultB)).toBe(false);
    expect(AppConfig.is_trusted_folder(folder, vaultA)).toBe(true);
    const stored = JSON.parse(fs.readFileSync(tmpFile, "utf-8"));
    expect(stored.trusted_folders).toEqual([{ path: folder, vault: vaultA }]);
    expect(stored.trusted_files).toEqual([{ path: file, vault: vaultA }]);
  });

  it("drops entries saved before when no vault was active", () => {
    fs.writeFileSync(tmpFile, JSON.stringify({ trusted_folders: [folder] }));
    expect(AppConfig.is_trusted_folder(folder, vaultA)).toBe(false);
  });
});
