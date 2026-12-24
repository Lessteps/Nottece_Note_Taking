import { describe, expect, it } from "vitest";
import { lookupsEnd, splitChatActions, textWhileWriting } from "./chatActions";

const b = (fence: string, body: string) => `\`\`\`${fence}\n${body}\n\`\`\``;

describe("splitChatActions", () => {
  it("finds every proposal of an answer, in order, and leaves the text", () => {
    const { text, cards } = splitChatActions(`Te propongo esto:\n\n${b("finance-action", '{"a":1}')}\n${b("tareas-action", '{"a":2}')}\n\nListo.`, 5);
    expect(text).toBe("Te propongo esto:\n\nListo.");
    expect(cards.map((c) => [c.fence, c.body])).toEqual([["finance-action", '{"a":1}'], ["tareas-action", '{"a":2}']]);
  });
  it("gives each card its own key, the same every time", () => {
    const twice = b("tareas-action", '{"a":1}') + b("tareas-action", '{"a":1}');
    const keys = splitChatActions(twice, 5).cards.map((c) => c.key);
    expect(new Set(keys).size).toBe(2);
    expect(splitChatActions(twice, 5).cards.map((c) => c.key)).toEqual(keys);
    expect(splitChatActions(twice, 6).cards.map((c) => c.key)).not.toEqual(keys);
  });
  it("opens a list into one card per change and keeps what is broken as a card", () => {
    expect(splitChatActions(b("tareas-action", '[{"a":1},{"a":2}]'), 1).cards.map((c) => c.body)).toEqual(['{"a":1}', '{"a":2}']);
    expect(splitChatActions(b("tareas-action", "{oops"), 1).cards).toMatchObject([{ body: "{oops" }]);
  });
  it("reads a proposal whole when the text it carries has code inside", () => {
    const body = JSON.stringify({ action: "create_note", title: "Code", content: "# A\n\n```js\nx()\n```\n" });
    const other = '{"action":"create_task","name":"b"}';
    const answer = `Listo:\n\`\`\`notas-action\n${body}\n\`\`\`\nY:\n\`\`\`tareas-action\n${other}\`\`\``;
    const { text, cards } = splitChatActions(answer, 1);
    expect(cards.map((c) => c.body)).toEqual([body, other]);
    expect(text).toBe("Listo:\n\nY:");
    // While it is written, nothing of it is seen at any moment.
    const whole = answer.slice(0, answer.indexOf("\nY:"));
    for (let i = 7; i <= whole.length; i++) expect(textWhileWriting(whole.slice(0, i))).toBe("Listo:");
  });
  it("shows a broken proposal as a card even when its end is not in a line of its own", () => {
    const { text, cards } = splitChatActions('Va:\n```tareas-action\n{"action":"x",}```', 1);
    expect([text, cards.map((c) => c.body)]).toEqual(["Va:", ['{"action":"x",}']]);
    expect(splitChatActions("```tareas-action {oops``` y después ```js``` más", 1).text).toBe("y después ```js``` más");
  });
  it("does not let a broken proposal take the next one with it", () => {
    const { cards } = splitChatActions('```notas-action\n{"action": "create_note", \n```\n```tareas-action\n{"action":"x"}\n```', 1);
    expect(cards.map((c) => c.fence)).toEqual(["notas-action", "tareas-action"]);
    expect(cards[1]!.body).toBe('{"action":"x"}');
  });
  it("leaves code and the actions of the notes assistant alone", () => {
    const text = `${b("json", '{"a":1}')}\n${b("nv-action", '{"a":1}')}`;
    expect(splitChatActions(text, 1)).toEqual({ text, cards: [], lookups: [] });
  });
});

describe("textWhileWriting", () => {
  it("hides a proposal while it arrives, from its first mark", () => {
    const whole = `Va:\n${b("finance-action", '{"a":1}')}`;
    for (let i = 4; i <= whole.length; i++) expect(textWhileWriting(whole.slice(0, i)).replace(/`+$/, "").trim()).toBe("Va:");
  });
  it("shows other code as it comes", () => {
    expect(textWhileWriting("```js\nlet a")).toBe("```js\nlet a");
  });
});

describe("lookups", () => {
  const ask = "```finance-consulta\n{\"from\":\"2026-03-01\"}\n```";
  it("are taken out of the text and told apart from the proposals", () => {
    const { text, cards, lookups } = splitChatActions(`Miro.\n${ask}\n\nGastaste 120.\n\`\`\`tareas-action\n{"a":1}\n\`\`\``, 1);
    expect(text).toBe("Miro.\n\nGastaste 120.");
    expect(lookups).toEqual([{ fence: "finance-consulta", body: '{"from":"2026-03-01"}' }]);
    expect(cards.map((c) => c.fence)).toEqual(["tareas-action"]);
  });
  it("do not change the key of the proposals that follow", () => {
    const card = '```tareas-action\n{"a":1}\n```';
    expect(splitChatActions(`${ask}\n${card}`, 1).cards).toEqual(splitChatActions(card, 1).cards);
  });
  it("are not seen while they arrive", () => {
    expect(textWhileWriting('Miro.\n```finance-consulta\n{"fr')).toBe("Miro.");
  });
  it("cut the answer where the model stops asking", () => {
    expect(lookupsEnd("Hola")).toBe(-1);
    expect(lookupsEnd(ask)).toBe(-1);
    expect(lookupsEnd(`${ask}\n\n\`\`\`fin`)).toBe(-1);
    expect(lookupsEnd(`${ask}\n${ask}`)).toBe(-1);
    expect(lookupsEnd(`${ask}\n${ask}\nSon`)).toBe(ask.length * 2 + 1);
    expect(lookupsEnd(`${ask}\n\`\`\`tareas-action\n{`)).toBe(ask.length);
  });
});
