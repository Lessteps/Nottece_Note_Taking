import { describe, expect, it } from "vitest";
import { splitChatActions, textWhileWriting } from "./chatActions";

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
  it("leaves code and the actions of the notes assistant alone", () => {
    const text = `${b("json", '{"a":1}')}\n${b("nv-action", '{"a":1}')}`;
    expect(splitChatActions(text, 1)).toEqual({ text, cards: [] });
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
