import { describe, expect, it } from "vitest";
import { lanesOf, laneChange } from "./projectBoard";
import type { Issue, ProjectDetail } from "./types";

const task = (id: string, over: Partial<Issue> = {}): Issue => ({ id, title: id, type: "Tarea", parent: "", priority: 2, assignee: "", done: false, colour: "", type_colour: "#111111", children: [], ...over }) as Issue;
const project = { kind: "software" } as ProjectDetail["project"];
const web = task("web", { type: "Submeta", title: "Web", colour: "#ff0000" });
const old = task("old", { type: "Submeta", title: "Vieja", done: true });
const empty = task("empty", { type: "Submeta", title: "Sin nada" });
const story = task("story", { parent: "web", priority: 4, assignee: "ana" });
const sub = task("sub", { type: "Subtarea", parent: "story" });
const loose = task("loose");
const detail = { project, issues: [web, old, empty, story, sub, loose], people: [{ id: "ana", name: "Ana", colour: "#00ff00" }, { id: "leo", name: "Leo", colour: "#0000ff" }] } as Pick<ProjectDetail, "project" | "issues" | "people">;
const shape = (by: "goal" | "person" | "priority") => lanesOf(by, [story, sub, loose], detail).map((l) => [l.name, l.tasks.map((t) => t.id)]);

describe("the lanes of the board", () => {
  it("puts each task in the lane of its epic, however deep it is; an open epic without tasks is still there to drop on", () => {
    expect(shape("goal")).toEqual([["Web", ["story", "sub"]], ["Sin nada", []], ["Sin épica", ["loose"]]]);
    expect(lanesOf("goal", [], { ...detail, project: { kind: "" } as ProjectDetail["project"] }).at(-1)!.name).toBe("Sin submeta");
    expect(lanesOf("goal", [], detail)[0]!.colour).toBe("#ff0000");
  });

  it("makes one per person and one per priority; someone who is not in the project any more counts as nobody", () => {
    expect(shape("person")).toEqual([["Ana", ["story"]], ["Leo", []], ["Sin responsable", ["sub", "loose"]]]);
    expect(lanesOf("person", [task("x", { assignee: "gone" })], detail).at(-1)!.tasks).toHaveLength(1);
    expect(shape("priority")).toEqual([["Urgente", ["story"]], ["Alta", []], ["Media", ["sub", "loose"]], ["Baja", []]]);
  });

  it("dropping a task in another lane changes what that lane is about, and a subtask never leaves its task", () => {
    const lane = (by: "goal" | "person" | "priority", name: string) => lanesOf(by, [story, sub, loose], detail).find((l) => l.name === name)!;
    expect(laneChange("goal", lane("goal", "Web"), loose, detail.issues)).toEqual({ parent: "web" });
    expect(laneChange("goal", lane("goal", "Sin épica"), story, detail.issues)).toEqual({ parent: "" });
    expect(laneChange("goal", lane("goal", "Sin nada"), sub, detail.issues)).toBeNull();
    expect(laneChange("person", lane("person", "Leo"), sub, detail.issues)).toEqual({ assignee: "leo" });
    expect(laneChange("priority", lane("priority", "Baja"), story, detail.issues)).toEqual({ priority: 1 });
    expect(laneChange("priority", lane("priority", "Urgente"), story, detail.issues)).toBeNull();
  });
});
