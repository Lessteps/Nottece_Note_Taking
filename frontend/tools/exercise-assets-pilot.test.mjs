import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const pilot = fileURLToPath(new URL("./exercise-assets-pilot.mjs", import.meta.url));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("separates real workout assets from a disposable build, verifies the bytes and rejects tampering", () => {
  const root = mkdtempSync(join(tmpdir(), "nv-exercise-assets-test-"));
  try {
    const dist = join(root, "dist");
    const artifacts = join(root, "out");
    const source = fileURLToPath(new URL("../node_modules/@bryllim/workout-guide/assets/", import.meta.url));
    execFileSync(process.execPath, [pilot, "stage", dist, artifacts, source]);
    const manifest = JSON.parse(readFileSync(join(artifacts, "exercise-assets.json"), "utf8"));
    assert.ok(manifest.files.length > 800);
    assert.equal(existsSync(join(dist, "workout-guide-assets")), false);
    const rel = "bench-press/frame-1.png";
    const separated = join(artifacts, "workout-guide-assets", rel);
    assert.equal(digest(readFileSync(separated)), digest(readFileSync(join(source, rel))));
    execFileSync(process.execPath, [pilot, "verify", dist, artifacts]);
    writeFileSync(separated, "corrupt");
    assert.throws(() => execFileSync(process.execPath, [pilot, "verify", dist, artifacts], { stdio: "pipe" }), /integridad/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
