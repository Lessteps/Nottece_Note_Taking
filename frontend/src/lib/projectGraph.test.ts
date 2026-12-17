import { describe, expect, it } from "vitest";
import {
  buildProjectGraph,
  buildProjectNodeGeneratePrompt,
  buildProjectNodeVerifyPrompt,
  computeFocusedNodeIds,
  computeIsolatedChainIds,
} from "./projectGraph";
import type { MentorPlan } from "./types";

function samplePlan(): MentorPlan {
  return {
    id: "plan-fs",
    name: "Full Stack Junior",
    start: "2026-10-06",
    end: "2027-04-05",
    subplans: [
      {
        id: "s-se",
        area: "Software Engineering",
        areaId: "software-engineering",
        groups: [{ id: "foundation", title: "Fundamentos", kind: "knowledge", order: 1 }],
        topics: [{ folder: "SE/22.1", title: "22.1 SE", targetWeek: 1, group: "foundation", completedAt: "2026-10-10" }],
      },
      {
        id: "s-fe",
        area: "Frontend",
        areaId: "frontend",
        groups: [
          { id: "lang-js", title: "JavaScript", kind: "language", order: 10 },
          { id: "ux-ui-design", title: "UX & UI Design", kind: "knowledge", order: 20 },
        ],
        topics: [
          { folder: "JS/2.2", title: "2.2 JS", targetWeek: 2, group: "lang-js" },
          { folder: "FE/5.3", title: "5.3 Interface design", targetWeek: 6, group: "ux-ui-design" },
        ],
      },
      {
        id: "s-be",
        area: "Backend",
        areaId: "backend",
        groups: [{ id: "backend-fundamentals", title: "Backend fundamentals", kind: "knowledge", order: 10 }],
        topics: [{ folder: "BE/4.0.1", title: "4.0.1 HTTP", targetWeek: 3, group: "backend-fundamentals" }],
      },
      {
        id: "s-db",
        area: "Databases",
        areaId: "databases",
        groups: [{ id: "databases-from-zero", title: "Databases from zero", kind: "knowledge", order: 10 }],
        topics: [{ folder: "DB/6.0", title: "6.0 DB", targetWeek: 3, group: "databases-from-zero" }],
      },
      {
        id: "s-tq",
        area: "Tooling and Quality",
        areaId: "tooling-and-quality",
        groups: [{ id: "terminal", title: "Terminal & Git", kind: "knowledge", order: 10 }],
        topics: [{ folder: "TQ/9.0.1", title: "9.0.1 Tools", targetWeek: 1, group: "terminal" }],
      },
    ],
  } as unknown as MentorPlan;
}

describe("projectGraph (Top-Down Decision Flowchart)", () => {
  it("builds vertical top-down nodes with start, build, decision gates, integrations, and final capstone", () => {
    const graph = buildProjectGraph(samplePlan());
    const start = graph.nodes.find((n) => n.kind === "start")!;
    const capstone = graph.nodes.find((n) => n.kind === "capstone")!;
    const decisions = graph.nodes.filter((n) => n.kind === "decision");
    const integrations = graph.nodes.filter((n) => n.kind === "integration");

    expect(start).toBeTruthy();
    expect(capstone).toBeTruthy();
    expect(start.y).toBeLessThan(capstone.y);
    expect(decisions.length).toBeGreaterThanOrEqual(2);
    expect(integrations.length).toBeGreaterThanOrEqual(1);
    const connectors = graph.nodes.filter((n) => n.kind === "connector");
    expect(connectors.length).toBeGreaterThanOrEqual(3);
    expect(connectors.every((c) => Boolean(c.artifactPath))).toBe(true);
    expect(graph.edges.some((e) => e.kind === "contract")).toBe(true);
    expect(graph.edges.some((e) => e.kind === "decision_yes")).toBe(true);
    expect(graph.edges.some((e) => e.kind === "decision_no")).toBe(true);
    expect(graph.edges.some((e) => e.kind === "integration")).toBe(true);

    // Isolate Chain traces full upstream & downstream dependencies of the API connector
    const chain = computeIsolatedChainIds(graph, "connector:api-client-contracts");
    expect(chain.nodeIds.has("connector:api-client-contracts")).toBe(true);
    expect(chain.nodeIds.has("connector:orm-repository-bridge")).toBe(true);
    expect(chain.nodeIds.has("node:databases:databases-from-zero")).toBe(true);
    expect(chain.nodeIds.has("integration:full-stack-app")).toBe(true);
    expect(chain.nodeIds.has("project-capstone-final")).toBe(true);
    expect(chain.edgeIds.size).toBeGreaterThanOrEqual(4);
  });

  it("supports Focus-in-Place by General Path, Area, and Subarea without losing neighbors", () => {
    const graph = buildProjectGraph(samplePlan());

    const all = computeFocusedNodeIds(graph, "all", "");
    expect(all.size).toBe(graph.nodes.length);

    const fe = computeFocusedNodeIds(graph, "frontend", "");
    expect(fe.has("node:frontend:ux-ui-design")).toBe(true);
    expect(fe.has("decision:ux-ui-validation")).toBe(true);
    expect(fe.has("integration:full-stack-app")).toBe(true);
    expect(fe.has("node:databases:databases-from-zero")).toBe(false);

    const ux = computeFocusedNodeIds(graph, "frontend", "ux-ui-design");
    expect(ux.has("node:frontend:ux-ui-design")).toBe(true);
    expect(ux.has("node:frontend:lang-js")).toBe(true); // upstream 1-hop context
    expect(ux.has("node:databases:databases-from-zero")).toBe(false);
  });

  it("builds 3-channel generate and verify prompts for any node", () => {
    const graph = buildProjectGraph(samplePlan());
    const uxNode = graph.nodes.find((n) => n.id === "node:frontend:ux-ui-design")!;

    const genAgent = buildProjectNodeGeneratePrompt("Full Stack Junior", uxNode, "agent");
    expect(genAgent).toContain("Local Coding Agent");
    expect(genAgent).toContain("UX & UI Design");

    const verWeb = buildProjectNodeVerifyPrompt("Full Stack Junior", uxNode, "web");
    expect(verWeb).toContain("Web Chat Audit");
    expect(verWeb).toContain("100/100");
  });
});
