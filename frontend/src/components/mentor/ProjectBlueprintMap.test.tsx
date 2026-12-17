// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { MentorPlan } from "../../lib/types";
import { ProjectBlueprintMap } from "./ProjectBlueprintMap";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../store/app", () => ({
  useApp: (selector: (s: { toast: () => void }) => unknown) => selector({ toast: vi.fn() }),
}));
vi.mock("../../store/mentorTesting", () => ({
  useMentorTesting: (selector: (s: { enabled: boolean }) => unknown) => selector({ enabled: false }),
}));
vi.mock("../settings/SettingsDialog", () => ({
  useSettingsDialog: (selector: (s: { set: () => void }) => unknown) => selector({ set: vi.fn() }),
}));

const samplePlan = {
  id: "full-stack",
  name: "Full Stack",
  areas: [
    {
      id: "software-engineering",
      name: "Software Engineering",
      color: "#38bdf8",
      subareas: [
        { id: "fundamentos", name: "Fundamentos obligatorios", topics: [{ id: "t1", title: "Requisitos" }] },
      ],
    },
    {
      id: "frontend",
      name: "Frontend",
      color: "#ec4899",
      subareas: [
        { id: "ux-ui", name: "UX & UI Design", topics: [{ id: "t2", title: "Figma" }] },
      ],
    },
  ],
} as unknown as MentorPlan;

afterEach(() => {
  document.body.innerHTML = "";
});

it("renders a compact collapsible top navbar and opens full node detail modal only on node click", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);

  await act(async () => {
    root.render(
      <ProjectBlueprintMap
        plan={samplePlan}
        areas={[]}
        onOpenKata={vi.fn()}
        onProjects={vi.fn()}
      />,
    );
  });

  // 1. Navbar is visible and compact (filters drawer collapsed by default)
  expect(host.querySelector('[data-testid="project-map-navbar"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="project-map-filters-drawer"]')).toBeNull();

  // Expand filters drawer
  const toggleFilters = host.querySelector('[data-testid="project-map-toggle-filters-btn"]') as HTMLButtonElement;
  await act(async () => toggleFilters.click());
  expect(host.querySelector('[data-testid="project-map-filters-drawer"]')).toBeTruthy();

  // Collapse entire navbar to floating pill & restore it
  const collapseNav = host.querySelector('[data-testid="project-map-collapse-nav-btn"]') as HTMLButtonElement;
  await act(async () => collapseNav.click());
  expect(host.querySelector('[data-testid="project-map-navbar"]')).toBeNull();
  const expandNav = host.querySelector('[data-testid="project-map-expand-nav-btn"]') as HTMLButtonElement;
  expect(expandNav).toBeTruthy();
  await act(async () => expandNav.click());
  expect(host.querySelector('[data-testid="project-map-navbar"]')).toBeTruthy();

  // 2. No permanent sidebar or modal on initial load
  expect(host.querySelector('[data-testid="project-node-inspector"]')).toBeNull();

  // 3. Clicking any deliverable node opens the full detail modal
  const firstNode = host.querySelector('[data-testid^="project-node-"]') as HTMLButtonElement;
  expect(firstNode).toBeTruthy();
  await act(async () => firstNode.click());

  const modal = host.querySelector('[data-testid="project-node-inspector"]');
  expect(modal).toBeTruthy();
  expect(host.querySelector('[role="dialog"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="channel-tab-api"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="channel-tab-web"]')).toBeTruthy();
  expect(host.querySelector('[data-testid="channel-tab-agent"]')).toBeTruthy();

  // 4. Escape closes the modal cleanly
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(host.querySelector('[data-testid="project-node-inspector"]')).toBeNull();

  act(() => root.unmount());
});
