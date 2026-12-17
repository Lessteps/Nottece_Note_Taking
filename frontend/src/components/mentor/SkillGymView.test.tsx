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
    skillGymErrors: vi.fn().mockResolvedValue({
      errors: [
        {
          id: "err_1",
          category: "logical",
          topic: "Off-by-one loop",
          discipline: "logic",
          skill: "Two Pointers & Sliding Window",
          explanation: "Límite superior mal calculado en ventana deslizante.",
          fix_en: "Use right < len(items)",
          repeat_count: 2,
          last_seen: "2026-12-17",
        },
      ],
    }),
    skillGymRecordError: vi.fn().mockResolvedValue({ ok: true }),
    skillGymResolveError: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

afterEach(() => {
  document.body.innerHTML = "";
});

it("supports 3-axis selection (category, subcategory/skill, language/engine), error-driven drills, and dedicated exercise window", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);

  await act(async () => {
    root.render(<SkillGymView />);
  });

  // 1. Starts in Lobby Catalog with 5 categories, 6 unique cards, and first card remediating the active error
  expect(host.querySelector('[data-testid="gym-sidebar"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="skill-gym-exercise-window"]')).toBeNull();
  const initialCards = host.querySelectorAll('[data-testid^="gym-drill-card-"]');
  expect(initialCards.length).toBe(6);
  expect(initialCards[0]?.getAttribute("data-error-remediation")).toBe("true");

  // 2. Switch language in Lógica from Python -> TypeScript independently!
  const tsBtn = host.querySelector('[data-testid="gym-medium-typescript"]') as HTMLButtonElement;
  expect(tsBtn).toBeTruthy();
  await act(async () => tsBtn.click());
  expect(host.querySelector('[data-testid="gym-catalog-grid"]')?.textContent).toContain("TypeScript");

  // 3. Switch to Databases -> choose NoSQL Mongo engine!
  const dbTrack = host.querySelector('[data-testid="gym-track-databases"]') as HTMLButtonElement;
  await act(async () => dbTrack.click());
  const mongoBtn = host.querySelector('[data-testid="gym-medium-nosql-mongo"]') as HTMLButtonElement;
  expect(mongoBtn).toBeTruthy();
  await act(async () => mongoBtn.click());
  expect(host.querySelector('[data-testid="gym-catalog-grid"]')?.textContent).toContain("NoSQL");

  // 4. Open dedicated Exercise Window and return to catalog
  const openBtn = host.querySelector('[data-testid="gym-open-drill-btn"]') as HTMLButtonElement;
  await act(async () => openBtn.click());
  expect(host.querySelector('[data-testid="skill-gym-exercise-window"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="gym-answer-textarea"]')).toBeTruthy();

  const backBtn = host.querySelector('[data-testid="gym-back-to-catalog-btn"]') as HTMLButtonElement;
  await act(async () => backBtn.click());
  expect(host.querySelector('[data-testid="skill-gym-exercise-window"]')).toBeNull();

  act(() => root.unmount());
});
