import { describe, expect, it } from "vitest";
import { isTrustedSender, parseBounds, parseBrowserAction, parseCaptureChoice } from "./ipcGuards.js";

describe("isTrustedSender", () => {
  it("accepts local files in production and the dev server origin in dev", () => {
    expect(isTrustedSender("file:///app/dist/index.html")).toBe(true);
    expect(isTrustedSender("http://localhost:5173/?note=a", "http://localhost:5173")).toBe(true);
  });
  it("rejects web pages, other origins and non-strings", () => {
    expect(isTrustedSender("https://evil.example/")).toBe(false);
    expect(isTrustedSender("http://localhost:6000/", "http://localhost:5173")).toBe(false);
    expect(isTrustedSender("file:///x", "http://localhost:5173")).toBe(false);
    expect(isTrustedSender(undefined)).toBe(false);
    expect(isTrustedSender("")).toBe(false);
  });
});

describe("parseBounds", () => {
  it("accepts finite numbers", () => {
    expect(parseBounds({ x: 1, y: 2, width: 3, height: 4 })).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });
  it.each([null, undefined, 5, {}, { x: 1, y: 2, width: "3", height: 4 }, { x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: Infinity, height: 1 }, { x: 1e9, y: 0, width: 1, height: 1 }])(
    "rejects %j",
    (v) => expect(() => parseBounds(v)).toThrow(/Medidas/),
  );
});

describe("parseCaptureChoice", () => {
  it("accepts the three known shapes", () => {
    expect(parseCaptureChoice({ kind: "full" })).toEqual({ kind: "full" });
    expect(parseCaptureChoice({ kind: "window", id: "w1" })).toEqual({ kind: "window", id: "w1" });
    expect(parseCaptureChoice({ kind: "image", dataUrl: "data:image/png;base64,AA" })).toEqual({ kind: "image", dataUrl: "data:image/png;base64,AA" });
  });
  it.each([null, "full", {}, { kind: "other" }, { kind: "window" }, { kind: "window", id: 3 }, { kind: "image", dataUrl: 5 }])("rejects %j", (v) =>
    expect(() => parseCaptureChoice(v)).toThrow(/Captura/),
  );
});

describe("parseBrowserAction", () => {
  it("allows only the known actions", () => {
    expect(parseBrowserAction("reload")).toBe("reload");
    expect(() => parseBrowserAction("destroy")).toThrow();
    expect(() => parseBrowserAction(undefined)).toThrow();
  });
});
