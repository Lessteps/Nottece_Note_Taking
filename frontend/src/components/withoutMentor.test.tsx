// @vitest-environment jsdom
// The interface without the Mentor module: nothing offers it, nothing asks for its plans, and it all returns with it.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const calls: string[] = [];
(window as unknown as { nv: unknown }).nv = { invoke: async (method: string) => { calls.push(method); return method === "mentor_plan_list" ? [] : method === "note_settings" ? { templates: [] } : {}; } };

import { afterEach, beforeEach, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { loadLivePlans } from "../lib/planImpactGuard";
import type { Occurrence } from "../lib/types";
import { useApp } from "../store/app";
import { useMentor } from "../store/mentor";
import { useRoute } from "../store/mentorRoute";
import { useSettingsDialog } from "../store/panelToggles";
import { isIntegratedBlock } from "./calendar/actions";
import { GoalsBoard } from "./goals/GoalsBoard";
import { PanelLaunchers } from "./notes/PanelLaunchers";
import { SettingsDialog } from "./settings/SettingsDialog";
import { TopBar } from "./Shell";
import { AddToPlan } from "./study/CurriculumHandoffPanel";
import { RouteToggle } from "./study/RouteUi";

let root: Root;
const withMentor = (mentor_available: boolean) => act(async () => { useApp.setState({ info: { vault_name: "v", mentor_available } as never }); });
const settle = () => act(async () => { await new Promise((ok) => setTimeout(ok, 30)); });
const mount = async (view: React.ReactNode) => { await act(async () => { root.render(view); }); await settle(); };

beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await withMentor(true);
  await settle();
  calls.length = 0;
});
afterEach(async () => {
  await act(async () => { useSettingsDialog.getState().set(false); root.unmount(); });
  document.body.innerHTML = "";
});

it.each([
  ["the button of the right strip", <PanelLaunchers module="notas" />, 'button[aria-label="Mentor"]'],
  ["the study clock", <TopBar />, 'button[aria-label="Pomodoro global"]'],
  ["linking a plan to a goal", <GoalsBoard />, '[data-testid="goals-link-mentor-btn"]'],
  ["the route switch", <RouteToggle />, '[data-testid="route-toggle"]'],
  ["adding topics to a plan", <AddToPlan folders={["A/B"]} />, '[data-testid="curriculum-add-noplan"]'],
  ["its settings", <SettingsDialog />, '[data-testid="mentor-testing-mode-toggle"]'],
])("hides %s, and shows it again", async (_what, view, selector) => {
  await act(async () => { useSettingsDialog.getState().show("mentor"); });
  await mount(view);
  await expect.poll(() => document.querySelector(selector)).not.toBeNull();
  await withMentor(false);
  await settle();
  expect(document.querySelector(selector)).toBeNull();
  await withMentor(true);
  await expect.poll(() => document.querySelector(selector)).not.toBeNull();
});

it("does not load the study clock until it knows which modules there are", async () => {
  await act(async () => { useApp.setState({ info: null }); });
  await mount(<TopBar />);
  expect(document.querySelector('button[aria-label="Pomodoro global"]')).toBeNull();
});

it("does not ask for plans, and forgets the ones it had read", async () => {
  await act(async () => { useMentor.setState({ plans: [{ id: "old" }] as never, plansLoaded: true }); });
  await withMentor(false);
  calls.length = 0;
  expect(useMentor.getState()).toMatchObject({ plans: [], plansLoaded: false });
  expect(await loadLivePlans()).toEqual([]);
  await act(async () => { await useMentor.getState().loadPlans(); await useRoute.getState().ensure(99); });
  expect(useRoute.getState()).toMatchObject({ kind: "none", snap: null, error: "" });
  expect(calls.filter((name) => name.startsWith("mentor_"))).toEqual([]);

  await withMentor(true);
  await act(async () => { await useMentor.getState().loadPlans(); });
  expect(calls).toContain("mentor_plan_list");
});

it("treats a study block of the calendar as any other event", async () => {
  const block = { id: "rt_area_backend", kind: "routine", title: "Backend", source: "routine" } as unknown as Occurrence;
  expect(isIntegratedBlock(block)).toBe(true);
  await withMentor(false);
  expect(isIntegratedBlock(block)).toBe(false);
});
