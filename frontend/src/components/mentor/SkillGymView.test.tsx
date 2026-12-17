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

afterEach(() => {
  document.body.innerHTML = "";
});

it("shows selectable multi-exercise catalog, filters by specific skill, and opens dedicated exercise window", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);

  await act(async () => {
    root.render(<SkillGymView />);
  });

  // 1. Starts in Lobby Catalog with 6 unique selectable cards (does NOT jump straight into exercise)
  expect(host.querySelector('[data-testid="gym-sidebar"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="skill-gym-exercise-window"]')).toBeNull();
  const initialCards = host.querySelectorAll('[data-testid^="gym-drill-card-"]');
  expect(initialCards.length).toBe(6);

  // 2. Selecting a specific skill filters all catalog cards to that exact skill
  const skillBtn = host.querySelector('[data-testid="gym-skill-Recursion & Tree Traversal"]') as HTMLButtonElement;
  expect(skillBtn).toBeTruthy();
  await act(async () => skillBtn.click());
  const filteredCards = [...host.querySelectorAll('[data-testid^="gym-drill-card-"]')];
  expect(filteredCards.length).toBe(6);
  expect(filteredCards.every((c) => c.textContent?.includes("Recursion & Tree Traversal"))).toBe(true);

  // 3. Clicking "Comenzar ejercicio" opens the dedicated Exercise Window
  const openBtn = host.querySelector('[data-testid="gym-open-drill-btn"]') as HTMLButtonElement;
  await act(async () => openBtn.click());
  expect(host.querySelector('[data-testid="skill-gym-exercise-window"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="gym-answer-textarea"]')).toBeTruthy();

  // 4. Returning to catalog works cleanly
  const backBtn = host.querySelector('[data-testid="gym-back-to-catalog-btn"]') as HTMLButtonElement;
  await act(async () => backBtn.click());
  expect(host.querySelector('[data-testid="skill-gym-exercise-window"]')).toBeNull();
  expect(host.querySelector('[data-testid="gym-catalog-grid"]')).toBeTruthy();

  act(() => root.unmount());
});
