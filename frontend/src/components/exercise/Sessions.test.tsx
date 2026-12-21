// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const summary = (over: Record<string, unknown> = {}) => ({ exercises: 0, sets: 0, volume: 0, duration_min: null, records: [], ...over });
let state: Record<string, unknown> = { session: null, summary: summary() };
const invoke = vi.fn(async (method: string): Promise<unknown> => {
  if (method === "ex_session") return state;
  if (method === "ex_session_start") {
    state = { session: { start: new Date().toISOString(), end: null }, summary: summary() };
    return state;
  }
  if (method === "ex_session_finish") {
    state = {
      session: { start: "2026-10-01T18:00:00.000Z", end: "2026-10-01T19:12:00.000Z" },
      summary: summary({
        exercises: 3, sets: 11, volume: 6420, duration_min: 72,
        records: [{ kind: "e1rm", id: "e1", name: "Press banca", weight: 82.5, reps: 5, e1rm: 96.25, previous: 93.33 }],
      }),
    };
    return state;
  }
  if (method === "ex_deload_week") return { due: true, streak: 7 };
  if (method === "ex_sessions") return [{ date: "2026-10-01", start: "x", end: "y", summary: summary({ sets: 11, duration_min: 72, records: [{}] }) }];
  return { ok: true };
});
(window as unknown as { nv: unknown }).nv = { invoke };

import { DeloadWeekBanner, formatDuration, SessionHistory, SessionPanel } from "./Sessions";

async function render(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
    await Promise.resolve();
  });
  return { host, cleanup: () => act(() => root.unmount()) };
}

const click = async (el: Element) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });

describe("SessionPanel", () => {
  beforeEach(() => {
    state = { session: null, summary: summary() };
  });

  it("today: start, train with a running clock, finish and get the summary with its records", async () => {
    const { host, cleanup } = await render(<SessionPanel date="2026-10-01" isToday version={0} />);
    try {
      await click(host.querySelector("[data-session-start]")!);
      expect(host.querySelector('[data-session-panel="open"]')).not.toBeNull();
      expect(host.querySelector("[data-session-clock]")!.textContent).toMatch(/^\d{2}:\d{2}$/);
      await click(host.querySelector("[data-session-finish]")!);
      const panel = host.querySelector('[data-session-panel="finished"]')!;
      expect(panel.textContent).toContain("1 h 12 min");
      expect(panel.textContent).toContain("11");
      expect(host.querySelector("[data-session-records]")!.textContent).toContain("Press banca");
    } finally {
      cleanup();
    }
  });

  it("a past day without a session or sets shows nothing, with sets shows what it added up to", async () => {
    let r = await render(<SessionPanel date="2026-09-01" isToday={false} version={0} />);
    expect(r.host.querySelector("[data-session-panel]")).toBeNull();
    r.cleanup();
    state = { session: null, summary: summary({ exercises: 2, sets: 6, volume: 2400 }) };
    r = await render(<SessionPanel date="2026-09-01" isToday={false} version={0} />);
    expect(r.host.querySelector('[data-session-panel="logged"]')!.textContent).toContain("2400");
    expect(r.host.querySelector("[data-session-start]")).toBeNull();
    r.cleanup();
  });
});

describe("SessionHistory", () => {
  it("lists the year's sessions with duration, sets and records", async () => {
    const { host, cleanup } = await render(<SessionHistory />);
    try {
      const row = host.querySelector('[data-session-row="2026-10-01"]')!;
      expect(row.textContent).toContain("1 h 12 min");
      expect(row.textContent).toContain("🏆 1");
    } finally {
      cleanup();
    }
  });

  it("formats durations", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(65)).toBe("1 h 05 min");
  });
});

describe("DeloadWeekBanner", () => {
  it("says a deload week is due and for how long you have trained hard", async () => {
    const { host, cleanup } = await render(<DeloadWeekBanner />);
    try {
      expect(host.querySelector("[data-deload-week]")!.textContent).toContain("7 semanas seguidas");
    } finally {
      cleanup();
    }
  });
});
