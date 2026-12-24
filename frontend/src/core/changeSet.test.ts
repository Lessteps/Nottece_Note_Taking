import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHANGED_LATER, recordChanges, revertChanges } from "./changeSet";

let root = "";
const file = (rel: string) => join(root, rel);
const write = (rel: string, value: unknown) => {
  mkdirSync(join(file(rel), ".."), { recursive: true });
  writeFileSync(file(rel), typeof value === "string" ? value : JSON.stringify(value));
};
const json = (rel: string) => JSON.parse(readFileSync(file(rel), "utf8"));
const change = (run: () => void) => recordChanges(root, ["data"], run).changes;

beforeEach(() => { root = mkdtempSync(join(tmpdir(), "nv-changes-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe("taking a change back", () => {
  it("removes a record and leaves the ones added later", () => {
    const first = change(() => write("data/2026/day.json", { movements: [{ id: "a", n: 1 }] }));
    write("data/2026/day.json", { movements: [{ id: "a", n: 1 }, { id: "b", n: 2 }] });
    revertChanges(root, first);
    expect(json("data/2026/day.json")).toEqual({ movements: [{ id: "b", n: 2 }] });
  });

  it("removes a file it created, with the folders left empty, and keeps the module's own", () => {
    const made = change(() => write("data/2026/day.json", { movements: [{ id: "a" }] }));
    revertChanges(root, made);
    expect(existsSync(file("data/2026"))).toBe(false);
    expect(existsSync(file("data"))).toBe(true);
  });

  it("brings a deleted record back to its place", () => {
    write("data/list.json", [{ id: "a" }, { id: "b" }, { id: "c" }]);
    const gone = change(() => write("data/list.json", [{ id: "a" }, { id: "c" }]));
    revertChanges(root, gone);
    expect(json("data/list.json").map((x: { id: string }) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("gives back the fields it changed and respects the others", () => {
    write("data/list.json", { water: 0, updated_at: "1", items: [{ id: "a", name: "old", tag: "x" }] });
    const edit = change(() => write("data/list.json", { water: 500, updated_at: "2", items: [{ id: "a", name: "new", tag: "x" }] }));
    write("data/list.json", { water: 500, updated_at: "3", items: [{ id: "a", name: "new", tag: "mine" }] });
    revertChanges(root, edit);
    expect(json("data/list.json")).toEqual({ water: 0, updated_at: "3", items: [{ id: "a", name: "old", tag: "mine" }] });
  });

  it("refuses when the same thing changed later, and touches nothing", () => {
    write("data/a.json", { water: 0 });
    write("data/b.md", "one");
    const edit = change(() => { write("data/a.json", { water: 500 }); write("data/b.md", "two"); });
    write("data/b.md", "three");
    expect(() => revertChanges(root, edit)).toThrow(CHANGED_LATER);
    expect(json("data/a.json")).toEqual({ water: 500 });

    write("data/a.json", { items: [{ id: "a", n: 1 }] });
    const added = change(() => write("data/a.json", { items: [{ id: "a", n: 1 }, { id: "b", n: 1 }] }));
    write("data/a.json", { items: [{ id: "a", n: 1 }, { id: "b", n: 9 }] });
    expect(() => revertChanges(root, added)).toThrow(CHANGED_LATER);
  });

  it("restores a deleted text file and follows a renamed one", () => {
    write("data/task.md", "hello");
    const gone = change(() => { rmSync(file("data/task.md")); write("data/other.md", "hello"); });
    revertChanges(root, gone);
    expect(readFileSync(file("data/task.md"), "utf8")).toBe("hello");
    expect(existsSync(file("data/other.md"))).toBe(false);
  });

  it("leaves nothing half done when it fails", () => {
    write("data/list.json", [{ id: "a" }]);
    expect(() => change(() => { write("data/list.json", [{ id: "a" }, { id: "b" }]); throw new Error("no"); })).toThrow("no");
    expect(json("data/list.json")).toEqual([{ id: "a" }]);
  });

  it("tells records apart by date when they have no id", () => {
    write("data/p.json", { weight_history: [{ date: "2026-01-01", weight: 70 }] });
    const add = change(() => write("data/p.json", { weight_history: [{ date: "2026-01-01", weight: 71 }, { date: "2026-01-02", weight: 69 }] }));
    write("data/p.json", { weight_history: [{ date: "2026-01-01", weight: 71 }, { date: "2026-01-02", weight: 69 }, { date: "2026-01-03", weight: 68 }] });
    revertChanges(root, add);
    expect(json("data/p.json").weight_history).toEqual([{ date: "2026-01-01", weight: 70 }, { date: "2026-01-03", weight: 68 }]);
  });
});
