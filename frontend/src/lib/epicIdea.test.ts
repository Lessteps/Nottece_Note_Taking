import { describe, expect, it } from "vitest";
import { epicPrompt, readEpic } from "./epicIdea";

const story = { title: "Pagar con tarjeta", who: "clienta", want: "pagar con tarjeta", so: "no usar efectivo", points: 5, priority: 3, criteria: ["Acepta Visa", " "] };

describe("an idea as an epic with its stories", () => {
  it("reads what an AI answers, whatever surrounds it", () => {
    expect(readEpic(`Claro:\n\`\`\`json\n${JSON.stringify({ title: "Pagos", goal: "Cobrar en la web", stories: [story] })}\n\`\`\`\n¡Suerte!`)).toEqual({
      title: "Pagos", goal: "Cobrar en la web", stories: [{ ...story, criteria: ["Acepta Visa"] }],
    });
  });

  it("leaves out what is not worth keeping and says when there is nothing to use", () => {
    const [read] = readEpic(JSON.stringify({ title: "Pagos", stories: [{ title: "A", points: 400, priority: 9, criteria: "x" }, { title: "" }, null] })).stories;
    expect(read).toEqual({ title: "A", who: "", want: "", so: "", points: null, priority: 2, criteria: [] });
    for (const bad of ["", "No puedo", "{", '{"title":"A","stories":[]}', '{"stories":[{"title":"A"}]}']) expect(() => readEpic(bad)).toThrow();
  });

  it("asks with the idea, the project and the epics it already has", () => {
    const text = epicPrompt("Cobrar en la web", { name: "Tienda", description: "Venta de plantas" }, ["Catálogo"]);
    for (const part of ["Cobrar en la web", "Tienda", "Venta de plantas", "Catálogo", '"stories"']) expect(text).toContain(part);
    expect(epicPrompt("X", { name: "T", description: "" }, [])).not.toContain("undefined");
  });
});
