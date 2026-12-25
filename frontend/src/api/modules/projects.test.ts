import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../core/errors.js";
import { ProjectManager } from "../../core/projectManager.js";
import { AppState } from "../appState.js";
import { filesApi } from "./files.js";
import { projectsApi } from "./projects.js";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("projectsApi", () => {
  let tmpDir: string;
  let app: AppState;
  let api: ReturnType<typeof projectsApi>;
  let fApi: ReturnType<typeof filesApi>;
  let p: Record<string, any>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_proj_"));
    app = new AppState(tmpDir);
    api = projectsApi(app);
    fApi = filesApi(app);
    p = api.projects_create({ name: "Portafolio web", status: "En curso" });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("test_create_and_board_numbers", () => {
    expect(p.key).toBe("PW");
    const x = api.projects_issue_create(p.id, { title: "Hero", priority: 3 }) as Record<string, any>;
    expect(x.key).toBe("PW-1");
    const card = api.projects_list()[0] as Record<string, any>;
    expect(card.summary.total).toBe(1);
    expect(new ProjectManager(tmpDir).issues(p.id)[0]!.title).toBe("Hero");
  });

  it("test_kanban_move_to_done_stamps_done_at", () => {
    const x = api.projects_issue_create(p.id, { title: "Hero" }) as Record<string, any>;
    api.projects_issue_move(p.id, x.id, "Hecho", 0);
    const data = api.projects_get(p.id) as Record<string, any>;
    const issue = data.issues[0];
    expect(issue.done).toBe(true);
    expect(issue.done_at).not.toBeNull();
    expect(() => api.projects_issue_move(p.id, x.id, "Inventada", 0)).toThrow(ApiError);
  });

  it("test_children_and_reparent", () => {
    const goal = api.projects_issue_create(p.id, { title: "MVP", type: "Submeta" }) as Record<string, any>;
    const task = api.projects_issue_create(p.id, { title: "Login" }) as Record<string, any>;
    api.projects_issue_update(p.id, task.id, { parent: goal.id });
    const data = api.projects_get(p.id) as Record<string, any>;
    const by = new Map(data.issues.map((i: any) => [i.id, i]));
    expect((by.get(goal.id) as any).children).toEqual([task.id]);
    expect(data.stats.submetas[0].total).toBe(1);
  });

  it("test_columns_rename_keeps_issues", () => {
    const x = api.projects_issue_create(p.id, { title: "Hero", status: "En curso" }) as Record<string, any>;
    api.projects_update(p.id, {
      columns: ["Backlog", "Haciendo", "Listo"],
      done_column: "Listo",
      renames: { "En curso": "Haciendo" },
    });
    const data = api.projects_get(p.id) as Record<string, any>;
    const issue = data.issues[0];
    expect(issue.status).toBe("Haciendo");
    expect(issue.id).toBe(x.id);
  });

  it("test_fields_cannot_inject_frontmatter", () => {
    const x = api.projects_issue_create(p.id, { title: "a\nstatus: Hecho" }) as Record<string, any>;
    api.projects_issue_update(p.id, x.id, {
      labels: ["ui,ux", "x\ny"],
      linked_notes: ["Notas/A.md"],
      linked_folder: "Docs",
    });
    const issueFile = path.join(tmpDir, ".notevault", "proyectos", p.id, "issues", `${x.id}.md`);
    const text = fs.readFileSync(issueFile, "utf-8");
    const frontmatter = text.split("---")[1]!.replace('title: "a status: Hecho"', "");
    expect(frontmatter).not.toContain("\nstatus: Hecho");

    const data = api.projects_get(p.id) as Record<string, any>;
    const issue = data.issues[0];
    expect(issue.labels).toEqual(["ui ux", "x y"]);
    expect(issue.linked_notes).toEqual(["Notas/A.md"]);

    const badList = [
      { status: "Nope" },
      { type: "Épica" },
      { due_time: "7pm" },
      { attachments: ["../../x.png"] },
    ];
    for (const bad of badList) {
      expect(() => api.projects_issue_update(p.id, x.id, bad)).toThrow(ApiError);
    }
  });

  it("test_project_notes_are_confined", () => {
    const made = api.projects_note_create(p.id, "", "Idea") as Record<string, any>;
    api.projects_note_write(p.id, made.path, "# Idea\n\ntexto\n");
    const note = api.projects_note_read(p.id, "Idea.md") as Record<string, any>;
    expect(note.raw).toContain("texto");

    const badPaths = ["../Otro.md", "/etc/passwd", ".oculto.md", "x/../../y.md"];
    for (const bad of badPaths) {
      expect(() => api.projects_note_write(p.id, bad, "x")).toThrow(ApiError);
    }
  });

  it.runIf(process.platform !== "win32")("saves a project note by replacing the file, never by writing over it in place", () => {
    const made = api.projects_note_create(p.id, "", "Atomica") as Record<string, any>;
    api.projects_note_write(p.id, made.path, "# Atomica\n\nuno\n");
    const abs = (fs.readdirSync(tmpDir, { recursive: true }) as string[])
      .map((rel) => path.join(tmpDir, rel))
      .find((f) => path.basename(f) === "Atomica.md")!;
    const before = fs.statSync(abs).ino;

    api.projects_note_write(p.id, made.path, "# Atomica\n\ndos\n");

    expect(fs.statSync(abs).ino).not.toBe(before);
    expect(fs.readFileSync(abs, "utf-8")).toBe("# Atomica\n\ndos\n");
    expect(fs.readdirSync(path.dirname(abs)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("test_attachments", () => {
    const x = api.projects_issue_create(p.id, { title: "Captura" }) as Record<string, any>;
    const ref = (fApi.attach_add("proyectos", x.id, "shot.png", PNG) as Record<string, any>).ref;
    api.projects_issue_update(p.id, x.id, { attachments: [ref] });
    expect(fApi.attach_read(ref).data_url).toMatch(/^data:image\/png;base64,/);

    expect(() => fApi.attach_add("notas", "x", "a.png", PNG)).toThrow(ApiError);
    expect(() => fApi.attach_add("proyectos", "../x", "a.png", PNG)).toThrow(ApiError);
    expect(() => fApi.attach_add("proyectos", "x", "a.exe", PNG)).toThrow(ApiError);
    expect(() => fApi.attach_read("../secret.png")).toThrow(ApiError);

    fApi.attach_remove(ref);
    expect(() => fApi.attach_read(ref)).toThrow(ApiError);
  });

  it("test_delete_goes_to_trash", () => {
    api.projects_delete(p.id);
    expect(api.projects_list()).toEqual([]);
    const trash = path.join(tmpDir, ".notevault", ".papelera");
    expect(fs.existsSync(trash)).toBe(true);
  });

  it("test_meta_and_notes_list", () => {
    const meta = api.projects_meta();
    expect(meta.statuses).toBeDefined();
    expect(meta.types).toBeDefined();
    expect(meta.default_columns).toBeDefined();

    const createdNote = api.projects_note_create(p.id, "", "Documento") as Record<string, any>;
    const list = api.projects_notes_list(p.id) as Array<Record<string, any>>;
    expect(list.some((n) => n.path === createdNote.path)).toBe(true);

    api.projects_note_delete(p.id, createdNote.path);
    const listAfter = api.projects_notes_list(p.id) as Array<Record<string, any>>;
    expect(listAfter.some((n) => n.path === createdNote.path)).toBe(false);
  });

  it("a project can start from a template, with its columns, its first tasks and its cycles", () => {
    const made = api.projects_create({ name: "Lanzamiento", template: "marketing", with_tasks: true, cycle_weeks: 1 }) as Record<string, any>;
    expect(made.columns).toEqual(["Ideas", "En producción", "Por aprobar", "Programado", "Publicado"]);
    expect([made.done_column, made.cycle_weeks]).toEqual(["Publicado", 1]);
    const d = api.projects_get(made.id) as Record<string, any>;
    expect(d.issues.map((i: any) => [i.title, i.status, i.cycle]).slice(0, 2)).toEqual([
      ["Definir el objetivo y el público", "Ideas", ""], ["Escribir el mensaje principal", "Ideas", ""],
    ]);
    expect(d.cycles.map((c: any) => [c.number, c.state])).toEqual([[1, "actual"], [2, "próximo"]]);

    const own = api.projects_create({ name: "A mi modo", template: "marketing", columns: ["Uno", "Dos"] }) as Record<string, any>;
    expect(own.columns).toEqual(["Uno", "Dos"]);
    expect((api.projects_get(own.id) as any).issues).toEqual([]);
    expect(() => api.projects_create({ name: "X", template: "nada" })).toThrow(ApiError);
    expect(() => api.projects_create({ name: "X", cycle_weeks: 3 })).toThrow(ApiError);
    expect(api.projects_list()).toHaveLength(3);
  });

  it("a new project can take types, fields, rules and limits, with its first tasks dated from the delivery", () => {
    const made = api.projects_create({
      name: "Boda", template: "evento", with_tasks: true, deadline: "2099-06-30", limits: { "En gestión": 3 },
      types: [{ name: "Proveedor", icon: "🚚", colour: "#ff922b" }], fields: [{ name: "Costo", kind: "number", card: true }],
      rules: [{ when: "created", of: "Proveedor", then: "label", to: "pedir precio" }, { when: "overdue", then: "priority", to: "+1" }],
    }) as Record<string, any>;
    expect(made.types.map((t: any) => t.name)).toEqual(["Proveedor"]);
    expect(made.fields.map((f: any) => [f.name, f.card])).toEqual([["Costo", true]]);
    expect(made.rules.map((r: any) => [r.when, r.then])).toEqual([["created", "label"], ["overdue", "priority"]]);
    expect(made.limits).toEqual({ "En gestión": 3 });
    const { issues } = api.projects_get(made.id) as Record<string, any>;
    expect(issues.some((i: any) => i.type === "Proveedor")).toBe(true);
    expect(issues.every((i: any) => i.due > "2099-01-01" && i.due <= "2099-06-30")).toBe(true);
    // The rules are for what comes later, not for what the template puts.
    expect(issues.flatMap((i: any) => i.labels)).toEqual([]);
    api.projects_issue_create(made.id, { title: "Flores", type: "Proveedor" });
    expect((api.projects_get(made.id) as any).issues.at(-1).labels).toEqual(["pedir precio"]);
  });

  it("the first tasks that would already be late are for today", () => {
    const day = (n: number): string => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const made = api.projects_create({ name: "Cumpleaños", template: "evento", with_tasks: true, deadline: day(8) }) as Record<string, any>;
    const { issues } = api.projects_get(made.id) as Record<string, any>;
    expect(issues.map((i: any) => i.due)).toEqual([day(0), day(0), day(0), day(0), day(0), day(3)]);
    expect(issues.some((i: any) => i.overdue)).toBe(false);
  });

  it("without the types of its template, its first tasks are ordinary ones", () => {
    const made = api.projects_create({ name: "Boda", template: "evento", with_tasks: true }) as Record<string, any>;
    const { issues } = api.projects_get(made.id) as Record<string, any>;
    expect(new Set(issues.map((i: any) => i.type))).toEqual(new Set(["Tarea"]));
    expect(issues.every((i: any) => !i.due)).toBe(true);
  });

  it("nothing is created when something of the new project is wrong", () => {
    const bad = [{ rules: [{ when: "enters", of: "Nada", then: "priority", to: "4" }] }, { types: [{ name: "Tarea" }] }, { fields: [{ name: "Canal", kind: "list", options: [] }] }, { limits: "x" }, { cycle_weeks: 3 }];
    for (const x of bad) expect(() => api.projects_create({ name: "X", ...x })).toThrow(ApiError);
    expect(api.projects_list()).toHaveLength(1);
  });

  it("gives tasks to people, and only theirs can be changed in the comments", () => {
    const ana = api.projects_person_save(p.id, { name: "  Ana " });
    const mine = api.projects_me_save("Dylan");
    api.projects_person_save(p.id, { id: mine.id, name: "Dylan" });
    expect(() => api.projects_person_save(p.id, { name: "ana" })).toThrow("Ya hay alguien que se llama «ana»");
    expect(() => api.projects_person_save(p.id, { name: " " })).toThrow(ApiError);
    expect(() => api.projects_person_save(p.id, { id: "../../x", name: "X" })).toThrow(ApiError);
    const a = api.projects_issue_create(p.id, { title: "A", assignee: ana.id }) as Record<string, any>;
    expect(() => api.projects_issue_update(p.id, a.id, { assignee: "u20200101-aaaaaa" })).toThrow(ApiError);
    const d = api.projects_get(p.id) as Record<string, any>;
    expect([d.people.map((x: any) => x.name), d.me, d.issues[0].assignee]).toEqual([["Ana", "Dylan"], mine, ana.id]);

    const said = api.projects_comment_save(p.id, a.id, { text: " Listo " });
    api.projects_me_save("Dylan");
    expect(api.projects_comment_save(p.id, a.id, { id: said.id, text: "Casi" })).toMatchObject({ text: "Casi", name: "Dylan" });
    const file = path.join(tmpDir, ".notevault/proyectos", p.id, "comentarios", a.id, `${said.id}.md`);
    fs.writeFileSync(file, fs.readFileSync(file, "utf-8").replace(mine.id, ana.id));
    expect(() => api.projects_comment_save(p.id, a.id, { id: said.id, text: "Otra cosa" })).toThrow("Solo quien escribió");
    expect(() => api.projects_comment_delete(p.id, a.id, said.id)).toThrow("Solo quien escribió");
    expect(() => api.projects_comment_save(p.id, a.id, { text: "  " })).toThrow(ApiError);
    expect(api.projects_issue_activity(p.id, a.id)).toMatchObject({ comments: [{ text: "Casi" }], history: [{ field: "created" }] });

    api.projects_person_remove(p.id, ana.id);
    expect((api.projects_get(p.id) as any).issues[0].assignee).toBe("");
  });

  it("a task waits for others, but two never wait for each other", () => {
    const [a, b] = ["A", "B"].map((title) => api.projects_issue_create(p.id, { title }) as Record<string, any>);
    expect(api.projects_issue_update(p.id, b!.id, { blocked_by: [a!.id, "nada"] })).toMatchObject({ blocked: true, blocked_by: [a!.id] });
    expect(() => api.projects_issue_update(p.id, a!.id, { blocked_by: [b!.id] })).toThrow("se bloquearían entre ellas");
    expect(() => api.projects_issue_update(p.id, a!.id, { blocked_by: [a!.id] })).toThrow("a sí misma");
    expect(api.projects_my_work()).toMatchObject({ shared: false, groups: [{ name: "Bloqueadas", tasks: [{ title: "B", waits_for: [a!.key], project: { name: "Portafolio web" } }] }] });
  });

  it("plans tasks in the cycles of the project, and says how each one goes", () => {
    const before = api.projects_get(p.id) as Record<string, any>;
    expect([before.cycles, before.pace, before.project.cycle_weeks]).toEqual([[], null, null]);
    api.projects_cycles_start(p.id, 2, null);
    const [now, next] = (api.projects_get(p.id) as any).cycles;
    const a = api.projects_issue_create(p.id, { title: "A", cycle: now.id, estimate_min: 60 }) as Record<string, any>;
    const b = api.projects_issue_create(p.id, { title: "B" }) as Record<string, any>;
    const sub = api.projects_issue_create(p.id, { title: "A1", type: "Subtarea", parent: a.id }) as Record<string, any>;
    expect([a.cycle, b.cycle, sub.cycle]).toEqual([now.id, "", now.id]);
    expect([a.card, sub.card]).toEqual([true, false]);
    expect((api.projects_issue_update(p.id, b.id, { cycle: next.id }) as any).cycle).toBe(next.id);
    expect(() => api.projects_issue_update(p.id, sub.id, { cycle: next.id })).toThrow(ApiError);
    api.projects_issue_move(p.id, a.id, "Hecho", 0);
    api.projects_cycle_update(p.id, now.id, { goal: "Publicar la portada" });
    const d = api.projects_get(p.id) as Record<string, any>;
    // The subtask that is left of A counts by itself.
    expect(d.cycles[0]).toMatchObject({ total: 2, finished: 1, estimate_min: 60, goal: "Publicar la portada", days_left: 13 });
    expect(d.cycles[1]).toMatchObject({ total: 1, finished: 0, goal: "" });

    expect(() => api.projects_issue_update(p.id, b.id, { cycle: "c19990101" })).toThrow(ApiError);
    expect(() => api.projects_cycles_start(p.id, 3, null)).toThrow(ApiError);
    expect(() => api.projects_cycle_update(p.id, "../x", { goal: "" })).toThrow(ApiError);

    api.projects_cycles_stop(p.id);
    const after = api.projects_get(p.id) as Record<string, any>;
    expect([after.project.cycle_weeks, after.issues.find((i: any) => i.id === b.id).cycle]).toEqual([null, ""]);
  });
});
