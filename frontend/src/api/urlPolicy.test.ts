import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { isAllowedWebviewSrc, isAppUrl, isExternalWebUrl, isIpcAllowed } from "../../electron/urlPolicy";

const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, "..", "..", rel), "utf-8");

describe("urlPolicy", () => {
  it("hands only http(s) links to the OS browser", () => {
    expect(isExternalWebUrl("https://example.com")).toBe(true);
    expect(isExternalWebUrl("HTTP://example.com")).toBe(true);
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "ms-msdt:/id", "smb://host/share", ""]) {
      expect(isExternalWebUrl(bad), bad).toBe(false);
    }
  });

  it("keeps navigation inside the app only for the app origin", () => {
    expect(isAppUrl("file:///app/dist/index.html", undefined)).toBe(true);
    expect(isAppUrl("https://evil.example", undefined)).toBe(false);
    expect(isAppUrl("http://localhost:5173/?note=a", "http://localhost:5173")).toBe(true);
    expect(isAppUrl("file:///etc/passwd", "http://localhost:5173")).toBe(false);
  });

  it("restricts the webview source to web origins or a blank page", () => {
    for (const ok of ["https://a.com", "http://a.com", "about:blank", "data:text/html,<p>x</p>"]) expect(isAllowedWebviewSrc(ok), ok).toBe(true);
    for (const bad of ["file:///etc/passwd", "javascript:1", "chrome://gpu"]) expect(isAllowedWebviewSrc(bad), bad).toBe(false);
  });
});

describe("every app window is hardened", () => {
  for (const file of ["electron/main.ts", "electron/windowFactory.ts"]) {
    it(`${file} calls hardenWindow and opens no URL on its own`, () => {
      const src = read(file);
      expect(src).toMatch(/hardenWindow\(win,/);
      expect(src).not.toMatch(/shell\.openExternal/);
    });
  }
});

describe("isIpcAllowed", () => {
  const index = "file:///app/dist/index.html";
  const packaged = { devUrl: undefined, indexFileUrl: index };
  const dev = { devUrl: "http://localhost:5173", indexFileUrl: index };
  const call = (over: Partial<Parameters<typeof isIpcAllowed>[0]>) => ({ frameUrl: index, isTopFrame: true, isOverlay: false, method: "notes_list", ...over });

  it("accepts the app's own top frame, with or without a query", () => {
    expect(isIpcAllowed(call({}), packaged)).toBe(true);
    expect(isIpcAllowed(call({ frameUrl: `${index}?note=a.md` }), packaged)).toBe(true);
    expect(isIpcAllowed(call({ frameUrl: "http://localhost:5173/?note=a" }), dev)).toBe(true);
  });

  it("refuses iframes, other local pages and other origins", () => {
    expect(isIpcAllowed(call({ isTopFrame: false }), packaged)).toBe(false);
    expect(isIpcAllowed(call({ frameUrl: "file:///tmp/evil.html" }), packaged)).toBe(false);
    expect(isIpcAllowed(call({ frameUrl: `${index}.evil/x` }), packaged)).toBe(false);
    expect(isIpcAllowed(call({ frameUrl: "https://example.com" }), packaged)).toBe(false);
    expect(isIpcAllowed(call({ frameUrl: "http://localhost:5173.evil.com/" }), dev)).toBe(false);
    expect(isIpcAllowed(call({ frameUrl: index }), dev)).toBe(false);
    expect(isIpcAllowed(call({ frameUrl: "" }), packaged)).toBe(false);
  });

  it("lets the capture overlay call only its two capture methods", () => {
    const overlay = { frameUrl: "file:///tmp/nv-capture-x/overlay.html", isOverlay: true };
    expect(isIpcAllowed(call({ ...overlay, method: "capture_commit" }), packaged)).toBe(true);
    expect(isIpcAllowed(call({ ...overlay, method: "capture_cancel" }), packaged)).toBe(true);
    expect(isIpcAllowed(call({ ...overlay, method: "notes_list" }), packaged)).toBe(false);
    expect(isIpcAllowed(call({ ...overlay, method: "window_close" }), packaged)).toBe(false);
  });
});

describe("ipc.ts wiring", () => {
  it("checks the caller and acts on the sender's window, not the focused one", () => {
    const src = read("electron/ipc.ts");
    expect(src).toMatch(/isIpcAllowed\(/);
    expect(src).not.toMatch(/getFocusedWindow/);
    expect(src).toMatch(/BrowserWindow\.fromWebContents/);
  });
});
