import { expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { diskExercises, readRawManifest, scanTopicDesigns } from "./topicDesignScan";
import { parseExercise } from "../practice/exerciseNote";

const root = process.env.NV_TEST_INTRO_VAULT;
(root ? it : it.skip)("la introducción real tiene teoría, canvas, manifiesto y ejercicios legibles", () => {
  const folder = "Programación/2.1 Python/2.1.0 Getting started with Python";
  const dir = path.join(root!, ...folder.split("/"));
  const manifest = readRawManifest(path.join(dir, "2.1.0 Getting started with Python.practica.md"));
  expect(manifest?.skills).toEqual(["implement", "trace"]);
  const exercises = diskExercises(root!, folder);
  expect(exercises).toHaveLength(3);
  expect(exercises.filter((e) => e.mode === "implement")).toHaveLength(2);
  expect(exercises.filter((e) => e.mode === "trace")).toHaveLength(1);
  for (const item of exercises) {
    const parsed = parseExercise(fs.readFileSync(item.path, "utf8"), item.path);
    expect(parsed.discipline).toBe("python");
    expect(parsed.statement).toBeTruthy(); expect(parsed.solution).toBeTruthy(); expect(parsed.rubric.length).toBeGreaterThan(0);
  }
  const design = scanTopicDesigns([{ folder, title: "2.1.0 Getting started with Python", subject: "programming" }], { root: root!, exercises }).get(folder)!;
  expect(design.items.filter((item) => ["theory", "contract", "canvas", "manifest", "practice_basic"].includes(item.id)).every((item) => item.ok)).toBe(true);
});
