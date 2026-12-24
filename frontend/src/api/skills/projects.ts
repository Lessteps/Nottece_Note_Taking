import {
  answer, block, bringBack, counted, dayOf, inPeriod, lines, listed, numberOf, objectOf, periodOf, pick, requiredText, says, textOf, unknownAction,
  type AssistantSkill, type Proposal,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import type { Trashed } from "../../core/store.js";
import { ISSUE_TYPES, LAYOUT, PROJECT_STATUSES } from "../../core/vaultFormat.js";
import { isSoftware, typeName } from "../../lib/projectSoftware.js";
import type { AppState } from "../appState.js";
import { projectsApi } from "../modules/projects.js";

const SHOWN_PROJECTS = 10;
const SHOWN_ISSUES = 25;
const PRIORITY = ["", "Baja", "Media", "Alta", "Urgente"];

type Row = Record<string, any> & { id: string; name: string };

export function projectsSkill(app: AppState): AssistantSkill {
  const api = projectsApi(app);
  const projects = () => api.projects_list() as Row[];
  const issues = (project: string) => (api.projects_get(project).issues as Array<Record<string, any>>).map((i): Row => ({ ...i, id: String(i.id), name: String(i.title) }));
  /** With the names each project gives to its types. */
  const worded = (p: Row, list: Row[]): Row[] => list.map((i) => ({ ...i, type: typeName(i.type, p as never) }));
  /** By its key («APP-3»), its id or its title. */
  const issueOf = (project: Row, wanted: unknown): Row => {
    const list = issues(project.id);
    return list.find((i) => i.key === textOf(wanted).toUpperCase()) ?? pick(list, wanted, `tarea de «${project.name}»`);
  };

  const ownTypes = (project: Row): string[] => project.types.map((t: { name: string }) => t.name);
  const fieldsOf = (project: Row, p: Proposal): Record<string, unknown> => {
    // In a software project the submeta is called epic.
    const type = textOf(p.type) === "Épica" ? "Submeta" : textOf(p.type);
    if (type && ![...ISSUE_TYPES, ...ownTypes(project)].includes(type)) throw new ApiError(`El tipo «${type.slice(0, 40)}» no existe.`);
    if (type === "Historia" && !isSoftware(project as never)) throw new ApiError(`«${project.name}» no es un proyecto de software: no tiene historias.`);
    const status = textOf(p.status, 60);
    if (status && !project.columns.includes(status)) throw new ApiError(`«${project.name}» no tiene la columna «${status}». Tiene: ${project.columns.join(", ")}.`);
    const priority = numberOf(p.priority, "La prioridad", { min: 1, max: 4 });
    const estimate = numberOf(p.estimate_min, "La estimación", { max: 100_000 });
    const due = dayOf(p.due);
    const labels = Array.isArray(p.labels) ? p.labels.map((l) => textOf(l, 40)).filter(Boolean) : [];
    return {
      ...(textOf(p.title) ? { title: textOf(p.title) } : {}), ...(type ? { type } : {}), ...(status ? { status } : {}), ...(priority ? { priority } : {}),
      ...(due ? { due } : {}), ...(estimate !== null ? { estimate_min: estimate } : {}), ...(labels.length ? { labels } : {}),
      ...(String(p.description ?? "").trim() ? { description: String(p.description).trim() } : {}),
    };
  };
  const shown = (project: Row, f: Record<string, any>) => lines(
    ["Título", f.title], ["Tipo", f.type && typeName(f.type, project as never)], ["Columna", f.status], f.priority && ["Prioridad", PRIORITY[f.priority]], ["Vence", f.due],
    f.estimate_min && ["Estimación", `${f.estimate_min} min`], ["Etiquetas", (f.labels ?? []).join(", ")], ["Descripción", f.description],
  );

  return {
    id: "proyectos",
    name: "Proyectos",
    fence: "proyectos-action",
    writes: [LAYOUT.projects_dir],
    context() {
      const open = projects().filter((p) => p.status !== "Terminado");
      if (!open.length) return "No hay proyectos abiertos.";
      return open.slice(0, SHOWN_PROJECTS).map((p) => {
        const list = worded(p, issues(p.id)).filter((i) => !i.done);
        return [
          `- [${p.id}] ${p.name} · ${p.status}${p.deadline ? ` · entrega ${p.deadline}` : ""} ${isSoftware(p as never) ? " · de software" : ""} · columnas: ${p.columns.join(", ")}${p.types.length ? ` · tipos propios: ${ownTypes(p).join(", ")}` : ""}`,
          ...list.slice(0, SHOWN_ISSUES).map((i) => `  - ${i.key} ${i.title} · ${i.type} · ${i.status}${i.due ? ` · vence ${i.due}` : ""}`),
        ].join("\n");
      }).join("\n");
    },
    asks: [
      "Todos sus proyectos, también los terminados; \"text\" busca en todas las tareas, y \"from\" y \"to\" muestran las que se terminaron en esas fechas:",
      block("proyectos-consulta", { text: "menú", from: "2026-01-01", to: "2026-03-31" }),
      "Un proyecto entero, con la descripción de cada tarea:",
      block("proyectos-consulta", { project: "id o nombre exacto" }),
    ].join("\n"),
    ask(q) {
      const period = periodOf(q);
      const list = projects();
      if (!list.length) return "No hay proyectos.";
      const row = (i: Row, more = 0): string =>
        `${i.key} ${i.title} · ${i.type} · ${i.status}${i.due ? ` · vence ${i.due}` : ""}${i.done_at ? ` · terminada el ${i.done_at}` : ""}${more && textOf(i.description) ? ` · ${textOf(i.description, more)}` : ""}`;
      if (textOf(q.project)) {
        const p = pick(list, q.project, "proyecto");
        const all = worded(p, issues(p.id)).filter((i) => says(q.text, i.title, i.description));
        return answer(`[${p.id}] ${p.name} · ${p.status}${p.deadline ? ` · entrega ${p.deadline}` : ""}`, textOf(p.description, 2000), listed("Tareas", all.map((i) => row(i, all.length > 30 ? 120 : 400))) || "Sin tareas.");
      }
      if (period || textOf(q.text)) {
        const found = list.flatMap((p) => worded(p, issues(p.id)).filter((i) => (!period || (i.done_at && inPeriod(i.done_at, period))) && says(q.text, i.title, i.description, ...(i.labels ?? []))).map((i) => `${p.name}: ${row(i, 200)}`));
        return listed("Tareas", found) || "No hay tareas así.";
      }
      return listed("Proyectos", list.map((p) => {
        const all = issues(p.id);
        return `[${p.id}] ${p.name} · ${p.status}${p.deadline ? ` · entrega ${p.deadline}` : ""} · ${all.filter((i) => i.done).length} de ${all.length} tareas terminadas`;
      }));
    },
    guide: [
      "Crear un proyecto con sus primeras tareas:",
      block("proyectos-action", { action: "create_project", name: "Página web", description: "Opcional", deadline: "2026-03-31", issues: ["Diseñar la portada"] }),
      `Crear una tarea en un proyecto ("type": ${ISSUE_TYPES.map((t) => `"${t}"`).join(", ")}; "Historia" y "Épica", que es su Submeta, solo en los de software; "priority" de 1 a 4):`,
      block("proyectos-action", { action: "create_issue", project: "id o nombre exacto", title: "Corregir el menú", type: "Error", priority: 3, due: "2026-02-10", description: "Opcional" }),
      "Cambiarla o moverla de columna, solo con lo que cambia:",
      block("proyectos-action", { action: "update_issue", project: "id o nombre exacto", issue: "clave, como WEB-3", changes: { status: "nombre exacto de la columna" } }),
      "Borrar una tarea, solo si lo pide:",
      block("proyectos-action", { action: "delete_issue", project: "id o nombre exacto", issue: "clave, como WEB-3" }),
      `Cambiar un proyecto, solo con lo que cambia ("status": ${PROJECT_STATUSES.map((s) => `"${s}"`).join(", ")}), o borrarlo con todas sus tareas, solo si lo pide:`,
      block("proyectos-action", { action: "update_project", project: "id o nombre exacto", changes: { status: "Terminado", deadline: "2026-04-30" } }),
      block("proyectos-action", { action: "delete_project", project: "id o nombre exacto" }),
    ].join("\n"),
    prepare(p) {
      if (p.action === "create_project") {
        const f = objectOf(p.project, p);
        const name = requiredText(f.name, "El proyecto necesita un nombre.", 120);
        const deadline = dayOf(f.deadline);
        const first = (Array.isArray(f.issues) ? f.issues : []).map((i) => textOf(objectOf(i).title ?? i)).filter(Boolean).slice(0, 30);
        return {
          title: "Nuevo proyecto",
          lines: lines(["Proyecto", name], ["Entrega", deadline], ["Descripción", f.description], ["Tareas", first.join(", ")]),
          run: () => {
            const made = api.projects_create({ name, ...(deadline ? { deadline } : {}), description: String(f.description ?? "") });
            for (const title of first) api.projects_issue_create(String(made.id), { title });
          },
        };
      }
      const project = pick(projects(), p.project, "proyecto");
      switch (p.action) {
        case "create_issue": {
          const fields = { ...fieldsOf(project, objectOf(p.issue, p)) };
          requiredText(fields.title, "La tarea necesita un título.");
          return { title: "Nueva tarea", lines: [["Proyecto", project.name], ...shown(project, fields)], run: () => void api.projects_issue_create(project.id, fields) };
        }
        case "update_issue": {
          const issue = issueOf(project, p.issue);
          const { status, ...rest } = fieldsOf(project, objectOf(p.changes)) as Record<string, any>;
          if (!status && !Object.keys(rest).length) throw new ApiError("La propuesta no dice qué cambiar.");
          return {
            title: status && !Object.keys(rest).length ? "Mover tarea" : "Cambiar tarea",
            lines: [["Tarea", `${issue.key} ${issue.title}`], ...shown(project, { ...rest, status })],
            run: () => {
              if (Object.keys(rest).length) api.projects_issue_update(project.id, issue.id, rest);
              if (status) api.projects_issue_move(project.id, issue.id, status, 0);
            },
          };
        }
        case "delete_issue": {
          const issue = issueOf(project, p.issue);
          return { title: "Borrar tarea", danger: true, lines: lines(["Proyecto", project.name], ["Tarea", `${issue.key} ${issue.title}`]), run: () => void api.projects_issue_delete(project.id, issue.id) };
        }
        case "update_project": {
          const c = objectOf(p.changes);
          const status = textOf(c.status, 40);
          if (status && !(PROJECT_STATUSES as readonly string[]).includes(status)) throw new ApiError(`El estado «${status}» no existe.`);
          const changes = {
            ...(textOf(c.name) ? { name: textOf(c.name, 120) } : {}), ...(status ? { status } : {}), ...(dayOf(c.deadline) ? { deadline: dayOf(c.deadline) } : {}),
            ...(textOf(c.description) ? { description: String(c.description) } : {}),
          };
          if (!Object.keys(changes).length) throw new ApiError("La propuesta no dice qué cambiar.");
          return {
            title: "Cambiar proyecto",
            lines: lines(["Proyecto", project.name], ["Nuevo nombre", changes.name], ["Estado", changes.status], ["Entrega", changes.deadline], ["Descripción", changes.description]),
            run: () => void api.projects_update(project.id, changes),
          };
        }
        case "delete_project": {
          const all = issues(project.id);
          return {
            title: "Borrar proyecto", danger: true,
            lines: lines(["Proyecto", project.name], ["Estado", project.status], ["Se borran también", all.length ? counted(all.length, "tarea", "tareas") : ""]),
            run: () => {
              const gone = app.mgrs().projects.delete(project.id);
              if (!gone) throw new ApiError("No se pudo borrar el proyecto.");
              return gone;
            },
          };
        }
        default: return unknownAction(p.action);
      }
    },
    undo: (gone: Trashed) => bringBack(app.root, gone),
  };
}
