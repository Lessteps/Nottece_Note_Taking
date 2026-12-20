// Desktop notification for finance events that need attention: a bill due today or tomorrow and a
// projected negative balance. Checked at start and every 30 minutes; each alert is shown ONCE (its id
// carries the date), so it never nags. Clicking it brings the window to the front and opens Finanzas.

import { BrowserWindow, Notification } from "electron";
import fs from "node:fs";
import path from "node:path";
import { APP_DATA_DIR } from "../src/api/appConfig";
import { getAppState } from "../src/api/registry";
import { todayIso } from "../src/core/dates";
import { alertsToAnnounce, computeFinanceAlerts, type FinanceAlert } from "../src/core/financeAlerts";

const STATE_FILE = path.join(APP_DATA_DIR, "finance-alerts-notified.json");
const EVERY_MS = 30 * 60 * 1000;
/** Announced ids older than this are forgotten so the file does not grow forever. */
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

function openFinance(): void {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send("nv-open-module", "finanzas");
}

function pruned(notified: Record<string, string>, today: string): Record<string, string> {
  const limit = new Date(`${today}T00:00:00`);
  limit.setDate(limit.getDate() - KEEP_DAYS);
  const cut = todayIso(limit);
  return Object.fromEntries(Object.entries(notified).filter(([, day]) => day >= cut));
}

export function checkFinanceAlerts(): void {
  const state = getAppState();
  if (!state || !Notification.isSupported()) return;
  let alerts: FinanceAlert[];
  try {
    alerts = computeFinanceAlerts(state.mgrs().finances, todayIso());
  } catch {
    return; // finance data unreadable: the next tick tries again
  }
  const today = todayIso();
  const notified = pruned(loadNotified(), today);
  const fresh = alertsToAnnounce(alerts, notified);
  if (!fresh.length) return;

  const first = fresh[0]!;
  const note = new Notification({
    title: fresh.length === 1 ? first.title : `${fresh.length} avisos de Finanzas`,
    body: fresh.length === 1 ? first.body : fresh.map((a) => a.title).join(" · "),
  });
  note.on("click", openFinance);
  note.show();
  for (const a of fresh) notified[a.id] = today;
  saveNotified(notified);
}

export function startFinanceNotifier(): void {
  setTimeout(checkFinanceAlerts, 12_000);
  setInterval(checkFinanceAlerts, EVERY_MS);
}
