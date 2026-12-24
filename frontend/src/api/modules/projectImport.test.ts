import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as client from "../../core/aiClient";
import { guessColumns, headersOf } from "../../lib/projectImport";
import type { Project, ProjectDetail } from "../../lib/types";
import { AppConfig } from "../appConfig";
import { AppState } from "../appState";
import { projectsApi } from "./projects";

let root: string;
let api: ReturnType<typeof projectsApi>;
const detail = (pid: string) => api.projects_get(pid) as unknown as ProjectDetail;
const bring = (text: string, name = "Tienda") => api.projects_import({ text, columns: guessColumns(headersOf(text)), name }) as unknown as Project;
const TEXT = `Summary,Issue key,Issue Type,Status,Assignee,Fix versions,Custom field (Story Points),Parent,Created,Resolved
Pagos,WEB-3,Epic,To Do,,,,,2026-03-01,
Tarjeta,WEB-5,Story,Done,Ana,1.0,5,WEB-3,2026-03-02,2026-03-20
Spike,WEB-9,Spike,To Do,Ana,,,,2026-03-02,
`;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-import-"));
  api = projectsApi(new AppState(root));
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

it("makes a project with the tasks of the file, keeping their keys", () => {
  const p = bring(TEXT);
  expect(p).toMatchObject({ name: "Tienda", key: "WEB", kind: "software", columns: ["To Do", "Done"], done_column: "Done", types: [{ name: "Spike" }] });
  const { issues, people, versions } = detail(p.id);
  const at = (key: string) => issues.find((i) => i.key === key)!;
  expect(issues.map((i) => i.key).sort()).toEqual(["WEB-3", "WEB-5", "WEB-9"]);
  expect(at("WEB-5")).toMatchObject({ title: "Tarjeta", type: "Historia", parent: at("WEB-3").id, done: true, done_at: "2026-03-20", created: "2026-03-02", points: 5, assignee: people[0]!.id, version: versions[0]!.id });
  expect(at("WEB-9").type).toBe("Spike");
  expect([people.map((x) => x.name), versions.map((v) => v.name)]).toEqual([["Ana"], ["1.0"]]);
  // The next one goes on from there.
  expect(api.projects_issue_create(p.id, { title: "Nueva" })).toMatchObject({ key: "WEB-10" });
  // A second time it is another project, with another key.
  expect(bring(TEXT, "Otra").key).not.toBe("WEB");
});

it("writes nothing when the file cannot be read", () => {
  expect(() => bring("Nada\nx")).toThrow("título");
  expect(() => api.projects_import({ text: TEXT, columns: { title: "Summary" } as never, name: "x" })).toThrow();
  expect(() => bring(TEXT, " ")).toThrow("nombre");
  expect(api.projects_list()).toEqual([]);
});

it("proposes an epic with the AI, and creates only what is accepted", async () => {
  vi.spyOn(AppConfig, "get_ai_config").mockReturnValue({ provider: "deepseek", api_key: "k", model: "m" });
  const pid = (api.projects_create({ name: "Tienda", template: "software", description: "Plantas" }) as { id: string }).id;
  const epic = { title: "Pagos", goal: "Cobrar", stories: [{ title: "Tarjeta", who: "clienta", want: "pagar", so: "", points: 5, priority: 3, criteria: ["Acepta Visa"] }] };
  const send = vi.spyOn(client, "sendChat").mockResolvedValue(JSON.stringify(epic));
  expect(await api.projects_epic_propose(pid, "Cobrar en la web")).toEqual(epic);
  expect(JSON.stringify(send.mock.calls[0])).toContain("Cobrar en la web");
  expect(detail(pid).issues).toEqual([]);

  api.projects_epic_create(pid, epic);
  const { issues } = detail(pid);
  const [parent, story] = [issues.find((i) => i.type === "Submeta")!, issues.find((i) => i.type === "Historia")!];
  expect(parent).toMatchObject({ title: "Pagos", description: "Cobrar" });
  expect(story).toMatchObject({ title: "Tarjeta", parent: parent.id, points: 5, priority: 3, criteria: [{ text: "Acepta Visa", done: false }], description: "**Como** clienta\n**quiero** pagar" });

  expect(() => api.projects_epic_create(pid, { title: "", goal: "", stories: [] })).toThrow();
  await expect(api.projects_epic_propose(pid, " ")).rejects.toThrow("idea");
  send.mockRejectedValue(new client.AIError("Sin conexión"));
  await expect(api.projects_epic_propose(pid, "Otra")).rejects.toThrow("Sin conexión");
  vi.spyOn(AppConfig, "get_ai_config").mockReturnValue({ provider: client.BRIDGE_CLAUDE });
  await expect(api.projects_epic_propose(pid, "Otra")).rejects.toThrow("Copiar petición");
  const other = (api.projects_create({ name: "Boda" }) as { id: string }).id;
  await expect(api.projects_epic_propose(other, "Otra")).rejects.toThrow("software");
  expect(detail(pid).issues).toHaveLength(2);
});
