// The app without the Notes module: its section leaves, every file of the vault can still be read and written by the rest.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppConfig } from "./appConfig";
import { modulesWithData, moduleDataSummary } from "./moduleData";
import { notesProvider } from "./notesProvider";
import { getAppState, getRegistry, initRegistry, setRuntimeNotes } from "./registry";

const SECTION = ["_assistant_skill_notas", "bookmarks", "create_folder", "daily_note", "knowledge_graph", "note_from_template", "tag_notes", "tags_list", "template_text"];
let vault: string;
let access: Record<string, boolean>;
const call = (name: string, ...args: unknown[]): any => getRegistry()[name]!(...args);
const skills = (): string[] => getAppState()!.skills().map((s) => s.id);

beforeEach(() => {
  vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-notes-boundary-"));
  access = { notas: true, app: true };
  vi.spyOn(AppConfig, "get_active_vault").mockReturnValue(vault);
  vi.spyOn(AppConfig, "get_chat_access").mockImplementation(() => access);
  initRegistry(vault);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(vault, { recursive: true, force: true });
});

it("takes away only its section, and brings it back", async () => {
  const { path: rel } = call("create_note", "Ideas", "");
  call("write_note", rel, "# Ideas\n\nTexto #viaje\n");
  expect(call("app_info").notes_available).toBe(true);
  const all = Object.keys(getRegistry()).sort();
  const tags = call("tags_list");
  expect(tags).toHaveLength(1);

  setRuntimeNotes(null);
  expect(call("app_info").notes_available).toBe(false);
  expect(all.filter((name) => !Object.hasOwn(getRegistry(), name))).toEqual(SECTION);
  // What every other module does with a note.
  expect(call("read_note", rel).raw).toContain("Texto #viaje");
  expect(call("write_note", rel, "# Ideas\n\nOtro texto #viaje\n")).toMatchObject({ ok: true });
  expect((await call("note_index")).map((n: { path: string }) => n.path)).toEqual([rel]);
  expect(call("list_dir", "").map((e: { path: string }) => e.path)).toContain(rel);
  expect(call("home_overview")).toBeTruthy();

  setRuntimeNotes(notesProvider);
  expect(Object.keys(getRegistry()).sort()).toEqual(all);
  expect(call("tags_list")).toEqual(tags);
  expect(call("read_note", rel).raw).toContain("Otro texto");
});

it("the chat neither sees nor changes the notes, even with the permission it had", () => {
  expect(skills()).toContain("notas");
  const daily = () => getAppState()!.skills().find((s) => s.id === "app")!.context();
  expect(daily()).toContain("daily_folder");
  setRuntimeNotes(null);
  expect(skills()).not.toContain("notas");
  expect(daily()).not.toContain("daily_folder");
  const action = { action: "create_note", title: "X" };
  expect(() => call("assistant_action_preview", action)).toThrow("instala Notas desde la Tienda");
  expect(() => call("assistant_action_apply", action)).toThrow("instala Notas desde la Tienda");
  expect(fs.readdirSync(vault).filter((name) => name.endsWith(".md"))).toEqual([]);
});

it("never offers to remove the notes: they are the vault", () => {
  call("create_note", "Ideas", "");
  const app = getAppState()!;
  expect(modulesWithData(app)).not.toContain("notas");
  expect(moduleDataSummary(app, "notas")).toBeNull();
});
