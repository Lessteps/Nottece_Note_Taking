// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { SkillGymView } from "./SkillGymView";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../store/app", () => ({
  useApp: (selector: (s: { toast: () => void }) => unknown) => selector({ toast: vi.fn() }),
}));
vi.mock("../../store/mentorTesting", () => ({
  useMentorTesting: (selector: (s: { enabled: boolean }) => unknown) => selector({ enabled: true }),
}));
vi.mock("../../lib/bridge", () => ({
  api: {
    skillGymEventsRead: vi.fn().mockResolvedValue({ events: [] }),
    skillGymEventAppend: vi.fn().mockResolvedValue({ ok: true, skipped: true }),
    skillGymRecordError: vi.fn().mockResolvedValue({ ok: true, skipped: true }),
    skillGymResolveError: vi.fn().mockResolvedValue({ ok: true, skipped: true }),
  },
}));

afterEach(() => {
  document.body.innerHTML = "";
});

it("enforces strict cascading dropdowns, Skill×Engine compatibility, locked skills, exercise window, and placement exam", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);

  await act(async () => {
    root.render(<SkillGymView />);
  });

  // 1. Starts on Databases/SQL vertical slice with unified streak, cascade dropdowns, and NO manual rank selector
  expect(host.querySelector('[data-testid="gym-unified-streak"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="gym-select-rank"]')).toBeNull();
  expect(host.querySelector('[data-testid="gym-mandatory-rank-badge"]')).toBeTruthy();
  const subSelect = host.querySelector('[data-testid="gym-select-subcategory"]') as HTMLSelectElement;
  const skillSelect = host.querySelector('[data-testid="gym-select-skill"]') as HTMLSelectElement;
  const engineSelect = host.querySelector('[data-testid="gym-select-engine"]') as HTMLSelectElement;
  expect(subSelect.options.length).toBeGreaterThanOrEqual(7); // Todas + 6 subcategories
  expect(skillSelect).toBeTruthy();
  expect(engineSelect).toBeTruthy();

  // Changing subcategory strictly narrows the Skill dropdown options!
  await act(async () => {
    subSelect.value = "db.filtering";
    subSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(skillSelect.options.length).toBe(3); // Todas + 2 filtering skills
  await act(async () => {
    subSelect.value = "";
    subSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });

  // Incompatible engine (git-cli) is disabled for Databases/SQL
  const gitOpt = [...engineSelect.options].find((o) => o.value === "git-cli");
  expect(gitOpt?.disabled).toBe(true);

  // Locked prerequisite skill (db.sql.inner_join) is visible with 🔒 and disabled
  const lockedOpt = [...skillSelect.options].find((o) => o.value === "db.sql.inner_join");
  expect(lockedOpt?.disabled).toBe(true);
  expect(lockedOpt?.textContent).toContain("🔒");

  // 2. Selecting db.sql.select_where strictly filters 100% of catalog cards to that skill
  await act(async () => {
    skillSelect.value = "db.sql.select_where";
    skillSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const cards = [...host.querySelectorAll('[data-testid^="gym-drill-card-"]')];
  expect(cards.length).toBeGreaterThan(0);
  expect(cards.every((c) => c.getAttribute("data-skill-id") === "db.sql.select_where")).toBe(true);

  // 3. Opening an unlocked R0 exercise opens the dedicated deterministic Exercise Window
  const openBtn = host.querySelector('[data-testid="gym-open-drill-btn"]') as HTMLButtonElement;
  await act(async () => openBtn.click());
  expect(host.querySelector('[data-testid="skill-gym-exercise-window"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="gym-run-deterministic-btn"]')).toBeTruthy();

  // Return to lobby and open Placement Exam
  const backBtn = host.querySelector('[data-testid="gym-back-to-catalog-btn"]') as HTMLButtonElement;
  await act(async () => backBtn.click());
  const placeBtn = host.querySelector('[data-testid="gym-placement-exam-btn"]') as HTMLButtonElement;
  await act(async () => placeBtn.click());
  expect(host.querySelector('[data-testid="gym-placement-view"]')).toBeTruthy();

  act(() => root.unmount());
});
