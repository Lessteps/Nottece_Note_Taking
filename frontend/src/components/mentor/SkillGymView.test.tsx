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
  const subBtn = host.querySelector('[data-testid="gym-select-subcategory"]') as HTMLButtonElement;
  const skillBtn = host.querySelector('[data-testid="gym-select-skill"]') as HTMLButtonElement;
  const engineBtn = host.querySelector('[data-testid="gym-select-engine"]') as HTMLButtonElement;
  expect(subBtn).toBeTruthy();
  expect(skillBtn).toBeTruthy();
  expect(engineBtn).toBeTruthy();

  // Open subcategory menu and select db.filtering
  await act(async () => subBtn.click());
  const subOpts = [...host.querySelectorAll('[data-testid="gym-select-subcategory-menu"] [role="option"]')];
  expect(subOpts.length).toBeGreaterThanOrEqual(7); // Todas + 6 subcategories
  const filteringOpt = subOpts.find((o) => o.getAttribute("data-value") === "db.filtering") as HTMLButtonElement;
  await act(async () => filteringOpt.click());

  // Open skill menu: strictly narrowed to 3 options (Todas + 2 filtering skills)
  await act(async () => skillBtn.click());
  expect(host.querySelectorAll('[data-testid="gym-select-skill-menu"] [role="option"]').length).toBe(3);
  await act(async () => skillBtn.click()); // close

  // Reset subcategory to Todas
  await act(async () => subBtn.click());
  const allSubOpt = host.querySelector('[data-testid="gym-select-subcategory-menu"] [data-value=""]') as HTMLButtonElement;
  await act(async () => allSubOpt.click());

  // Incompatible engine (git-cli) is disabled for Databases/SQL
  await act(async () => engineBtn.click());
  const gitOpt = host.querySelector('[data-testid="gym-select-engine-menu"] [data-value="git-cli"]') as HTMLButtonElement;
  expect(gitOpt?.disabled).toBe(true);
  await act(async () => engineBtn.click()); // close

  // Locked prerequisite skill (db.sql.inner_join) is disabled, has NO padlock emoji, and shows bright LVL badge
  await act(async () => skillBtn.click());
  const lockedOpt = host.querySelector('[data-testid="gym-select-skill-menu"] [data-value="db.sql.inner_join"]') as HTMLButtonElement;
  expect(lockedOpt?.disabled).toBe(true);
  expect(lockedOpt?.textContent).not.toContain("🔒");
  expect(lockedOpt?.textContent).toContain("LVL 1");

  // 2. Selecting db.sql.select_where strictly filters 100% of catalog cards to that skill
  const selectWhereOpt = host.querySelector('[data-testid="gym-select-skill-menu"] [data-value="db.sql.select_where"]') as HTMLButtonElement;
  await act(async () => selectWhereOpt.click());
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
