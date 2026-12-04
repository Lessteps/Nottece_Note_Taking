import { afterEach, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { dailyFoundationStatus, prepareDailyRepository } from "./practiceFoundation";
import { parseTopicManifest, computeTopicProgress } from "../practice/topic";
import { exerciseRef } from "../practice/exerciseIndex";
import { topicState } from "./plan";

const dirs: string[] = [];
const temp = () => { const p = fs.mkdtempSync(path.join(os.tmpdir(), "nv-foundation-")); dirs.push(p); return p; };
afterEach(() => { for (const p of dirs.splice(0)) fs.rmSync(p, { recursive: true, force: true }); });
const plan = (complete = false) => ({ id: "plan1", subplans: [{ id: "software", areaId: "software-engineering", topics: [{ title: "Requirements", group: "foundation", ...(complete ? { completedAt: "2026-12-01" } : {}) }, { title: "Architecture", group: "advanced" }] }] }) as never;

it("exige los fundamentos antes de preparar el repositorio y desbloquea solo tras vincularlo", () => {
  const vault = temp(); const folder = temp();
  expect(dailyFoundationStatus(vault, plan()).ready).toBe(false);
  expect(() => prepareDailyRepository(vault, plan(), folder)).toThrow(/fundamentos/);
  expect(fs.existsSync(path.join(folder, ".git"))).toBe(false);
  const status = prepareDailyRepository(vault, plan(true), folder);
  expect(status.ready).toBe(true);
  expect(fs.realpathSync.native(execFileSync("git", ["-C", folder, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim())).toBe(fs.realpathSync.native(folder));
  for (const name of ["docs", "src", "tests", "README.md"]) expect(fs.existsSync(path.join(folder, name))).toBe(true);
  fs.rmdirSync(path.join(folder, "src"));
  expect(dailyFoundationStatus(vault, plan(true))).toMatchObject({ ready: false, reason: expect.stringMatching(/carpeta principal/) });
  expect(prepareDailyRepository(vault, plan(true), folder).ready).toBe(true);
  fs.renameSync(path.join(folder, ".git"), path.join(folder, "git-removed"));
  expect(dailyFoundationStatus(vault, plan(true)).ready).toBe(false);
});

it("detecta un conflicto de estructura antes de inicializar Git", () => {
  const vault = temp(); const folder = temp();
  fs.writeFileSync(path.join(folder, "src"), "contenido existente");
  expect(() => prepareDailyRepository(vault, plan(true), folder)).toThrow(/src/);
  expect(fs.readFileSync(path.join(folder, "src"), "utf8")).toBe("contenido existente");
  expect(fs.existsSync(path.join(folder, ".git"))).toBe(false);
  expect(fs.existsSync(path.join(folder, "docs"))).toBe(false);
});

it("conserva los archivos existentes y no inicializa un repositorio dentro de otro", () => {
  const vault = temp(); const folder = temp();
  fs.writeFileSync(path.join(folder, "README.md"), "Mi documentación");
  prepareDailyRepository(vault, plan(true), folder);
  expect(fs.readFileSync(path.join(folder, "README.md"), "utf8")).toBe("Mi documentación");
  expect(() => prepareDailyRepository(vault, plan(true), path.join(folder, "src"))).toThrow(/raíz/);
});

it("no impone el requisito a planes que no tienen el área", () => {
  expect(dailyFoundationStatus(temp(), { id: "otro", subplans: [] }).ready).toBe(true);
});

it("un ejercicio de los fundamentos puede completar su manifiesto de práctica", () => {
  const manifest = parseTopicManifest({ type: "practica", subject: "programming", title: "Software engineering", skills: ["explain"], min_per_skill: 1, target_difficulty: 1, exam: "none" })!;
  const exercise = exerciseRef("/vault/topic/Ejercicios/explain/one.md", "/vault", { id: "foundation-one", subject: "programming", mode: "explain", discipline: "programming", difficulty: 1 });
  expect(manifest.skills).toEqual(["explain"]);
  expect(exercise.mode).toBe("explain");
  const progress = computeTopicProgress(manifest, [exercise], { "foundation-one": { attempts: [{ verdict: "correct", score: 90 }] } });
  expect(progress.completenessPct).toBe(100);
  expect(topicState({ progress, attemptCount: 1 } as never)).toBe("completo");
});
