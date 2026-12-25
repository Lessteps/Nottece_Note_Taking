import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { OptionalModulePackages } from "./optionalModulePackages.js";

const artifact = Buffer.from("official pilot package fixture");
const entry = { id: "pilot", sha256: createHash("sha256").update(artifact).digest("hex") };

let root: string;
let packagesDir: string;
const open = () => new OptionalModulePackages(packagesDir, [entry]);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-module-packages-"));
  packagesDir = path.join(root, "module-packages");
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("optional module packages", () => {
  it("installs only on request, survives reopening, and can be removed and reinstalled without touching vault data", () => {
    const vault = path.join(root, "vault");
    fs.mkdirSync(vault);
    const note = path.join(vault, "Pilot.md");
    fs.writeFileSync(note, "User data");
    expect(open().read(entry.id)).toBeNull();
    expect(fs.existsSync(packagesDir)).toBe(false);

    open().install(entry.id, artifact);
    expect(open().read(entry.id)).toEqual(artifact);
    expect(fs.readdirSync(packagesDir)).toEqual(["pilot.pkg"]);

    open().uninstall(entry.id);
    expect(open().read(entry.id)).toBeNull();
    expect(fs.readdirSync(packagesDir)).toEqual([]);
    expect(fs.readFileSync(note, "utf8")).toBe("User data");

    open().install(entry.id, artifact);
    expect(open().read(entry.id)).toEqual(artifact);
    expect(fs.readFileSync(note, "utf8")).toBe("User data");
  });

  it("rejects modified or unofficial packages without replacing a valid installation", () => {
    const packages = open();
    expect(() => packages.install(entry.id, Buffer.from("modified"))).toThrow(/integridad/);
    expect(fs.existsSync(packagesDir)).toBe(false);
    packages.install(entry.id, artifact);
    expect(() => packages.install(entry.id, Buffer.from("modified"))).toThrow(/integridad/);
    expect(() => packages.install("../pilot", artifact)).toThrow(/catálogo/);
    expect(() => packages.uninstall("../pilot")).toThrow(/catálogo/);
    expect(packages.read(entry.id)).toEqual(artifact);
  });

  it("does not return bytes changed on disk and allows the official package to repair them", () => {
    const packages = open();
    packages.install(entry.id, artifact);
    fs.writeFileSync(path.join(packagesDir, "pilot.pkg"), "modified");
    expect(() => packages.read(entry.id)).toThrow(/integridad/);
    packages.install(entry.id, artifact);
    expect(packages.read(entry.id)).toEqual(artifact);
  });
});

describe("telling another version from a damaged package", () => {
  const write = (bytes: Uint8Array) => {
    fs.mkdirSync(packagesDir, { recursive: true });
    fs.writeFileSync(path.join(packagesDir, "pilot.pkg"), bytes);
  };
  const other = gzipSync(JSON.stringify({ format: 1, backend: "export {}", files: {} }));

  it("recognizes an intact package of another version, which still cannot be read", () => {
    write(other);
    expect(open().hasOtherVersion(entry.id)).toBe(true);
    expect(() => open().read(entry.id)).toThrow("integridad");
  });

  it("does not take for another version a missing, current, altered or foreign file", () => {
    expect(open().hasOtherVersion(entry.id)).toBe(false);
    write(artifact);
    expect(open().hasOtherVersion(entry.id)).toBe(false);
    const altered = Buffer.from(other);
    altered[altered.length - 6]! ^= 1; // the CRC no longer matches
    write(altered);
    expect(open().hasOtherVersion(entry.id)).toBe(false);
    write(gzipSync("not a package"));
    expect(open().hasOtherVersion(entry.id)).toBe(false);
    write(gzipSync("null"));
    expect(open().hasOtherVersion(entry.id)).toBe(false);
  });

  describe("included in the installer", () => {
    const stored = () => path.join(packagesDir, "pilot.pkg");

    it("comes installed, and stays removed when the user removes it", () => {
      expect(open().readIncluded(entry.id, artifact, false)).toEqual(artifact);
      expect(fs.readFileSync(stored())).toEqual(artifact);
      open().uninstall(entry.id);
      expect(open().readIncluded(entry.id, artifact, true)).toBeNull();
      expect(fs.existsSync(stored())).toBe(false);
    });

    it("replaces the package of another version and a damaged one, also when it had been removed before", () => {
      for (const [bytes, removed] of [[gzipSync(JSON.stringify({ format: 1 })), false], [Buffer.from("cut"), true]] as const) {
        fs.mkdirSync(packagesDir, { recursive: true });
        fs.writeFileSync(stored(), bytes);
        expect(open().readIncluded(entry.id, artifact, removed)).toEqual(artifact);
        expect(fs.readFileSync(stored())).toEqual(artifact);
      }
    });

    it("opens when the stored one cannot be read, unless it had been removed", () => {
      fs.mkdirSync(stored(), { recursive: true }); // reading a folder fails, on every system and for any user
      expect(open().readIncluded(entry.id, artifact, false)).toEqual(artifact);
      expect(() => open().readIncluded(entry.id, artifact, true)).toThrow();
    });

    it("keeps one installed again after being removed through the next update", () => {
      open().install(entry.id, artifact);
      expect(open().readIncluded(entry.id, artifact, true)).toEqual(artifact);
    });

    it("opens even when it cannot be stored, and never with other bytes", () => {
      fs.writeFileSync(packagesDir, "a file where the folder should be");
      const packages = open();
      packages.read = () => null;
      expect(packages.readIncluded(entry.id, artifact, false)).toEqual(artifact);
      expect(() => packages.readIncluded(entry.id, Buffer.from("other"), false)).toThrow(/integridad/);
    });
  });
});
