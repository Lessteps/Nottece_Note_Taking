// Desktop reminders for Ejercicio: a training day with nothing done yet (from 17:00) and a streak
// that breaks tonight (from 20:00). Checked at start and every 15 minutes; each reminder is shown
// ONCE (its id carries the date). Clicking it brings the window to the front and opens Ejercicio.
// Turned off from the module (perfil.json `reminders: false`).

import { BrowserWindow, Notification } from "electron";
import fs from "node:fs";
import path from "node:path";
import { APP_DATA_DIR } from "../src/api/appConfig";
import { getAppState } from "../src/api/registry";
import { todayIso } from "../src/core/dates";
import { computeExerciseReminders, remindersToAnnounce, type ExerciseReminder } from "../src/core/exerciseReminders";

const STATE_FILE = path.join(APP_DATA_DIR, "exercise-reminders-notified.json");
const EVERY_MS = 15 * 60 * 1000;
const KEEP_DAYS = 14;

function loadNotified(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8")) as Record<string, string>;
  } catch {
    return {};
  }
}

function saveNotified(state: Record<string, string>): void {
  try {
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state), "utf-8");
  } catch {
    /* a lost record only means one repeated notification */
  }
}

function openExercise(): void {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send("nv-open-module", "ejercicio");
}

function pruned(notified: Record<string, string>, today: string): Record<string, string> {
  const limit = new Date(`${today}T00:00:00`);
  limit.setDate(limit.getDate() - KEEP_DAYS);
  const cut = todayIso(limit);
  return Object.fromEntries(Object.entries(notified).filter(([, day]) => day >= cut));
}

export function checkExerciseReminders(): void {
  const state = getAppState();
  if (!state || !Notification.isSupported()) return;
  let reminders: ExerciseReminder[];
  try {
    const exercise = state.mgrs().exercise;
    if (!exercise) return; // module not installed
    reminders = computeExerciseReminders(exercise, new Date());
  } catch {
    return; // exercise data unreadable: the next tick tries again
  }
  const today = todayIso();
  const notified = pruned(loadNotified(), today);
  const fresh = remindersToAnnounce(reminders, notified);
  if (!fresh.length) return;
  // The streak warning says everything the training-day nudge would: show the most urgent only.
  const shown = fresh.find((r) => r.kind === "streak_at_risk") ?? fresh[0]!;
  const note = new Notification({ title: shown.title, body: shown.body });
  note.on("click", openExercise);
  note.show();
  for (const r of fresh) notified[r.id] = today;
  saveNotified(notified);
}

export function startExerciseNotifier(): void {
  setTimeout(checkExerciseReminders, 15_000);
  setInterval(checkExerciseReminders, EVERY_MS);
}
