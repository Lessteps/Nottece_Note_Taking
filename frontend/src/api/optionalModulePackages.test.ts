import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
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
