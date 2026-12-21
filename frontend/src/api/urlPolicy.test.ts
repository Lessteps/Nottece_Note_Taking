import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { escapeHtml, isAllowedWebviewSrc, isAppUrl, isExternalWebUrl, isFileInside, isPublicAddress, isIpcAllowed, isPublicHttpUrl, isSafeHttpUrl } from "../../electron/urlPolicy";

const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, "..", "..", rel), "utf-8");

describe("urlPolicy", () => {
  it("tells public resolved addresses from private ones", () => {
    for (const ok of ["93.184.216.34", "1.1.1.1", "2606:4700:4700::1111"]) expect(isPublicAddress(ok), ok).toBe(true);
    for (const bad of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "172.20.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "", "not-an-ip"]) {
      expect(isPublicAddress(bad), bad).toBe(false);
    }
  });

  it("checks where a favicon host resolves before fetching it", () => {
    const src = read("electron/browserManager.ts");
    expect(src).toMatch(/lookup\(/);
    expect(src).toMatch(/isPublicAddress\(/);
  });

  it("serves local files only from inside the allowed roots", () => {
    const dist = path.resolve("/opt/notevault/resources/app.asar/dist");
    const capture = path.resolve("/tmp/nv-capture-abc");
    const roots = [dist, capture];
    expect(isFileInside(path.join(dist, "index.html"), roots)).toBe(true);
    expect(isFileInside(path.join(dist, "assets", "index-x1.js"), roots)).toBe(true);
    expect(isFileInside(path.join(capture, "shot.png"), roots)).toBe(true);
    expect(isFileInside(dist, roots)).toBe(true);
    for (const bad of [
      path.resolve("/home/user/.ssh/id_rsa"),
      path.join(dist, "..", "app.asar.unpacked", "secret"),
      path.join(dist, "..", "..", "..", "etc", "passwd"),
      path.resolve("/opt/notevault/resources/app.asar/dist-other/x.js"),
      path.resolve("/tmp/nv-capture-other/shot.png"),
    ]) {
      expect(isFileInside(bad, roots), bad).toBe(false);
    }
    expect(isFileInside(path.join(dist, "index.html"), [])).toBe(false);
  });

  it("routes the file protocol through the allowed-roots check", () => {
    const src = read("electron/moduleDelivery.ts");
    expect(src).toMatch(/isFileInside\(/);
    expect(src).toMatch(/status: 403/);
  });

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
    expect(isAppUrl("http://localhost:5173.evil.com/", "http://localhost:5173")).toBe(false);
    expect(isAppUrl("file:///app/dist/index.html?x=1", undefined, "file:///app/dist/index.html")).toBe(true);
    expect(isAppUrl("file:///etc/passwd", undefined, "file:///app/dist/index.html")).toBe(false);
    expect(isAppUrl("file:///etc/passwd", "http://localhost:5173")).toBe(false);
  });

  it("escapes HTML and validates safe/public HTTP URLs", () => {
    expect(escapeHtml(`<script>"a"&'b'</script>`)).toBe("&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;");
    expect(isSafeHttpUrl("https://example.com/a")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("FILE:///etc/passwd")).toBe(false);
    expect(isPublicHttpUrl("https://example.com/favicon.ico")).toBe(true);
    for (const priv of [
      "http://localhost/x",
      "http://127.0.0.1:8080/x",
      "http://169.254.169.254/latest",
      "http://192.168.1.1/",
      "http://10.0.0.1/",
      "http://[::]/x",
      "http://[::1]/x",
      "http://[::ffff:127.0.0.1]/x",
      "http://[::ffff:7f00:1]/x",
      "http://100.64.0.1/x",
      "http://100.127.255.254/x",
      "http://192.0.0.1/x",
      "http://224.0.0.1/x",
    ]) {
      expect(isPublicHttpUrl(priv), priv).toBe(false);
    }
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
