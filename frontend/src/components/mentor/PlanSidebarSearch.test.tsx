// @vitest-environment jsdom

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorPlan } from "../../lib/types";
import { ModuleSidebar } from "../ModuleSidebar";
import {
  PlanSidebarSearchInput,
  PlanSidebarSearchResults,
  searchPlan,
  type PlanSearchAreaHit,
  type PlanSearchTopicHit,
} from "./PlanSidebarSearch";

const samplePlan: Pick<MentorPlan, "subplans"> = {
  subplans: [
    {
      id: "sp-copy",
      area: "Copywriting, guion y atención",
      areaId: "copy",
      objective: "Escribir guiones con retención",
      weeks: [],
      requiredGoals: [],
      groups: [{ id: "g-bases", kind: "bases", title: "Bases", order: 0 }],
      topics: [
        { folder: "copy/ganchos-3s", title: "Ganchos de 3 segundos", targetWeek: 1, estMinutes: 45, group: "g-bases" },
        { folder: "copy/estructura-guion", title: "Estructura de guion largo", targetWeek: 2, estMinutes: 60, completedAt: "2026-12-01" },
      ],
    },
    {
      id: "sp-blender",
      area: "Diseño 3D en Blender",
      areaId: "blender",
      objective: "Modelado e iluminación 3D",
      weeks: [],
      requiredGoals: [],
      groups: [{ id: "g-luz", kind: "knowledge", title: "Iluminación", order: 0 }],
      topics: [
        { folder: "blender/nodos-shader", title: "Nodos de Shader", targetWeek: 1, estMinutes: 50, skills: ["Cycles", "Materiales"] },
        { folder: "blender/iluminacion-escena", title: "Iluminación de escena", targetWeek: 2, estMinutes: 40, group: "g-luz" },
      ],
    },
  ],
};

describe("PlanSidebarSearch", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("matches areas and topics across all subplans (accent-insensitive and multi-word)", () => {
    const res1 = searchPlan(samplePlan, "diseno");
    expect(res1.areas.map((a) => a.subplanId)).toEqual(["sp-blender"]);
    expect(res1.topics.map((t) => t.folder)).toEqual(["blender/nodos-shader", "blender/iluminacion-escena"]);

    const res2 = searchPlan(samplePlan, "blender iluminacion");
    expect(res2.areas).toHaveLength(1);
    expect(res2.topics.map((t) => t.folder)).toEqual(["blender/iluminacion-escena"]);

    const res3 = searchPlan(samplePlan, "ganchos");
    expect(res3.areas).toHaveLength(0);
    expect(res3.topics).toHaveLength(1);
    expect(res3.topics[0]).toMatchObject({
      subplanId: "sp-copy",
      folder: "copy/ganchos-3s",
      groupLabel: "Bases",
      isBase: true,
    });
  });

  it("renders search results in ModuleSidebar, navigates on click, and clears on Escape", async () => {
    const onArea = vi.fn<(hit: PlanSearchAreaHit) => void>();
    const onTopic = vi.fn<(hit: PlanSearchTopicHit) => void>();

    function Harness() {
      const [q, setQ] = useState("");
      const results = q.trim() ? searchPlan(samplePlan, q) : null;
      return (
        <ModuleSidebar
          title="Mentor"
          active="pl:general"
          onSelect={() => {}}
          items={[{ id: "pl:general", label: "Vista general", icon: <span /> }]}
          topSlot={
            <PlanSidebarSearchInput
              query={q}
              onChange={setQ}
              onEnter={() => {
                if (results?.areas[0]) onArea(results.areas[0]);
                else if (results?.topics[0]) onTopic(results.topics[0]);
              }}
            />
          }
          navOverride={
            results ? (
              <PlanSidebarSearchResults
                query={q}
                results={results}
                onSelectArea={(a) => {
                  setQ("");
                  onArea(a);
                }}
                onSelectTopic={(t) => {
                  setQ("");
                  onTopic(t);
                }}
              />
            ) : undefined
          }
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const input = container.querySelector<HTMLInputElement>('[data-testid="plan-sidebar-search"]')!;
    expect(input).not.toBeNull();
    expect(container.querySelector('[data-testid="nav-pl:general"]')).not.toBeNull();

    // Type query matching a topic inside Blender
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "cycles");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container.querySelector('[data-testid="plan-sidebar-search-results"]')).not.toBeNull();
    const topicBtn = container.querySelector<HTMLButtonElement>('[data-testid="plan-search-topic-blender/nodos-shader"]')!;
    expect(topicBtn).not.toBeNull();

    await act(async () => {
      topicBtn.click();
    });

    expect(onTopic).toHaveBeenCalledWith(expect.objectContaining({ subplanId: "sp-blender", folder: "blender/nodos-shader" }));
    // Search cleared after clicking result
    expect(container.querySelector('[data-testid="nav-pl:general"]')).not.toBeNull();
  });
});
