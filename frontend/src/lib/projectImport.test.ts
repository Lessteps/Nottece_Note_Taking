import { describe, expect, it } from "vitest";
import { guessColumns, headersOf, planImport, wikiToMarkdown } from "./projectImport";

const JIRA = `Summary,Issue key,Issue id,Issue Type,Status,Status Category,Project key,Project name,Priority,Assignee,Created,Resolved,Due date,Labels,Labels,Fix versions,Description,Custom field (Story Points),Parent,Custom field (Epic Link)
Pagos,WEB-1,10001,Epic,In Progress,In Progress,WEB,Tienda web,High,,03/Mar/26 9:12 AM,,,,,,"h2. Meta

*Cobrar* en la [web|https://a.co]",,,
"Pagar, con tarjeta",WEB-2,10002,Story,Closed,Done,WEB,Tienda web,Highest,Ana Ruiz,03/Mar/26 9:12 AM,24/Apr/26 6:00 PM,30/Apr/26 12:00 AM,web,pagos,1.0,,5.0,,WEB-1
Icono,WEB-4,10004,Sub-task,To Do,To Do,WEB,Tienda web,Medium,Leo,04/Mar/26 1:00 PM,,,,,,,,10002,
Caída,WEB-7,10007,Bug,Done,Done,WEB,Tienda web,Lowest,Ana Ruiz,04/Mar/26 1:00 PM,,,,,,,,,
Probar caché,WEB-8,10008,Spike,Done,Done,WEB,Tienda web,Medium,,04/Mar/26 1:00 PM,,,,,,,,,
Suelta,WEB-9,10009,Sub-task,To Do,To Do,WEB,Tienda web,Medium,,04/Mar/26 1:00 PM,,,,,,,,99999,
`;
const plan = (text: string, columns = guessColumns(headersOf(text))) => planImport(text, columns);

describe("tasks that come in a CSV", () => {
  it("finds the columns by their name, in English and in Spanish", () => {
    expect(guessColumns(headersOf(JIRA))).toMatchObject({ title: ["Summary"], key: ["Issue key"], points: ["Custom field (Story Points)"], parent: ["Parent", "Custom field (Epic Link)"], labels: ["Labels"] });
    expect(guessColumns(["Resumen", "Clave de incidencia", "Tipo de Incidencia", "Estado", "Persona asignada", "Campo personalizado (Story Points)"])).toMatchObject({
      title: ["Resumen"], key: ["Clave de incidencia"], type: ["Tipo de Incidencia"], status: ["Estado"], assignee: ["Persona asignada"], points: ["Campo personalizado (Story Points)"], due: [],
    });
  });

  it("reads a Jira export whole", () => {
    const p = plan(JIRA);
    expect(p).toMatchObject({ name: "Tienda web", key: "WEB", software: true, columns: ["To Do", "In Progress", "Done"], done: "Done", merged: ["Closed"], types: ["Spike"], people: ["Ana Ruiz", "Leo"], versions: ["1.0"], projects: 1, skipped: 0 });
    expect(p.tasks.map((t) => [t.number, t.type, t.status, t.priority, t.parent])).toEqual([
      [1, "Submeta", "In Progress", 3, -1], [2, "Historia", "Done", 4, 0], [4, "Subtarea", "To Do", 2, 1], [7, "Error", "Done", 1, -1], [8, "Spike", "Done", 2, -1],
      // Its task is not in the file.
      [9, "Tarea", "To Do", 2, -1],
    ]);
    expect(p.tasks[1]).toMatchObject({ title: "Pagar, con tarjeta", assignee: "Ana Ruiz", labels: ["web", "pagos"], version: "1.0", points: 5, created: "2026-03-03", done_at: "2026-04-24", due: "2026-04-30" });
    expect(p.tasks[0]!.description).toBe("## Meta\n\n**Cobrar** en la [web](https://a.co)");
  });

  it("reads any other table, with the columns that are told", () => {
    const text = "Cosa;Lista;Fecha;Cuando\nComprar;Pendiente;03/04/2026;x\nPagar;Terminado;25/04/2026;x\n;Pendiente;;\n";
    expect(() => plan(text)).toThrow("título");
    const p = plan(text, { ...guessColumns(headersOf(text)), title: ["Cosa"], due: ["Fecha"] });
    expect(p).toMatchObject({ name: "", key: "", software: false, columns: ["Pendiente", "Terminado"], done: "Terminado", types: [], skipped: 1 });
    // The day goes first: no month is the 25th.
    expect(p.tasks.map((t) => [t.title, t.type, t.due, t.number])).toEqual([["Comprar", "Tarea", "2026-04-03", 0], ["Pagar", "Tarea", "2026-04-25", 0]]);
    expect(plan("Title,Due date\nA,04/25/2026\nB,03/04/2026").tasks.map((t) => t.due)).toEqual(["2026-04-25", "2026-03-04"]);
    expect(plan("Title,Due date\nA,mañana\nB,2026-02-31\nC,2 ene 2026").tasks.map((t) => t.due)).toEqual(["", "", "2026-01-02"]);
  });

  it("always has a column to start in and one for what is done", () => {
    expect(plan("Title\nA")).toMatchObject({ columns: ["Por hacer", "En curso", "Hecho"], done: "Hecho" });
    expect(plan("Title,Status\nA,Doing")).toMatchObject({ columns: ["Doing", "Hecho"], done: "Hecho" });
    expect(plan("Title,Status\nA,Done")).toMatchObject({ columns: ["Por hacer", "Done"], done: "Done" });
  });

  it("does not keep the keys of several projects together, nor lets tasks hang from each other", () => {
    const p = plan("Summary,Issue key,Parent\nA,WEB-1,APP-1\nB,APP-1,WEB-1\n");
    expect(p).toMatchObject({ key: "", projects: 2 });
    expect(p.tasks.map((t) => t.number)).toEqual([0, 0]);
    expect(p.tasks[0]!.description).toContain("WEB-1");
    expect(p.tasks.filter((t) => t.parent < 0)).toHaveLength(1);
  });

  it("refuses what it cannot read", () => {
    expect(() => plan("Summary\n")).toThrow("tareas");
    expect(() => plan(`Summary\n${"A\n".repeat(5001)}`)).toThrow("5000");
  });

  it("writes the text of Jira as Markdown, leaving the code as it is", () => {
    expect(wikiToMarkdown("h1. Uno\n# paso\n** dentro\n{{x}} y _y_\n{code:js}\nh1. *a*\n{code}\nbq. cita")).toBe("# Uno\n1. paso\n  - dentro\n`x` y _y_\n```js\nh1. *a*\n```\n> cita");
  });
});
