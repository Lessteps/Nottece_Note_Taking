// The hour of each exercise in the calendar. They used to live in the "gym" habit, which is read while
// Exercise has no file of its own, so nobody loses the times they had set.
import * as fs from "node:fs";
import * as path from "node:path";
import type { ExerciseSchedules } from "../lib/exerciseTypes.js";
import { writeText } from "./store.js";
import { LAYOUT } from "./vaultFormat.js";

type Json = Record<string, any>;
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null; // missing or damaged
  }
}

const items = (value: unknown): ExerciseSchedules =>
  isObject(value) ? Object.fromEntries(Object.entries(value).filter(([, item]) => isObject(item))) : {};

function fromGymHabit(root: string): ExerciseSchedules {
  const config = readJson(path.join(root, LAYOUT.habits_config));
  const habits: unknown[] = isObject(config) && Array.isArray(config.habits) ? config.habits : [];
  const gym = habits.find((h): h is Json => isObject(h) && h.id === "gym");
  return items(gym?.exercise_schedules);
}

export function readExerciseSchedules(root: string): ExerciseSchedules {
  const file = path.join(root, LAYOUT.exercise_schedules);
  if (!fs.existsSync(file)) return fromGymHabit(root);
  const saved = readJson(file);
  return items(isObject(saved) ? saved.schedules : null);
}

export function writeExerciseSchedules(root: string, schedules: ExerciseSchedules): void {
  writeText(path.join(root, LAYOUT.exercise_schedules), JSON.stringify({ schedules }, null, 2));
}

/** Before the habits leave the vault with their data: Exercise keeps its times. */
export function keepExerciseSchedules(root: string): void {
  if (!fs.existsSync(path.join(root, LAYOUT.exercise_dir)) || fs.existsSync(path.join(root, LAYOUT.exercise_schedules))) return;
  const schedules = fromGymHabit(root);
  if (Object.keys(schedules).length) writeExerciseSchedules(root, schedules);
}
