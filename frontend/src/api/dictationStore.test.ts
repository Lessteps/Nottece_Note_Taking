import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DictationStore, dictationParts, type DictationPart } from "./dictationStore";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** A tar with these files, like the ones npm publishes. */
function tar(files: Record<string, Buffer>): Buffer {
  const blocks = Object.entries(files).flatMap(([name, bytes]) => {
    const header = Buffer.alloc(512);
    header.write(`package/${name}`, 0);
    header.write(`${bytes.length.toString(8).padStart(11, "0")}\0`, 124);
    header.write("0", 156);
    return [header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

const VOICE = Buffer.from("voice model ".repeat(20_000));
const TOKENS = Buffer.from("a 0\nb 1\n");
const ENGINE = Buffer.from("engine");
const ARCHIVE = tar({ "README.md": Buffer.from("x".repeat(700)), "engine.node": ENGINE });

let root: string;
let server: http.Server;
let base: string;
/** What the server was asked for: the path and the range. */
let asked: [string, string | undefined][];
let served: Record<string, Buffer>;
/** The server hangs up after this many bytes of the voice. */
let cutAt: number;
let ranges: boolean;

const parts = (): DictationPart[] => [
  { url: `${base}/engine.tgz`, name: "engine.tgz", size: ARCHIVE.length, sha256: sha(ARCHIVE), files: [{ name: "engine.node", size: ENGINE.length, sha256: sha(ENGINE) }] },
  { url: `${base}/voice.onnx`, name: "voice.onnx", size: VOICE.length, sha256: sha(VOICE) },
  { url: `${base}/tokens.txt`, name: "tokens.txt", size: TOKENS.length, sha256: sha(TOKENS) },
];
const store = (version = "v1", stall?: number) => new DictationStore(root, version, parts(), stall);
const install = (s: DictationStore, options: { cancel?: AbortSignal; onProgress?: (bytes: number) => void } = {}) => s.install(options);

beforeEach(async () => {
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nv-dictation-")), "dictation");
  asked = [];
  served = { "/engine.tgz": ARCHIVE, "/voice.onnx": VOICE, "/tokens.txt": TOKENS };
  cutAt = Infinity;
  ranges = true;
  server = http.createServer((req, res) => {
    const bytes = served[req.url!];
    asked.push([req.url!, req.headers.range]);
    if (!bytes) return void res.writeHead(404).end();
    const from = ranges ? Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0) : 0;
    const rest = bytes.subarray(from);
    res.writeHead(from ? 206 : 200, { "Content-Length": rest.length, ...(from ? { "Content-Range": `bytes ${from}-${bytes.length - 1}/${bytes.length}` } : {}) });
    if (req.url === "/voice.onnx" && cutAt < rest.length) res.write(rest.subarray(0, cutAt), () => setTimeout(() => res.destroy(), 30));
    else res.end(rest);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((ok) => server.close(ok));
  fs.rmSync(path.dirname(root), { recursive: true, force: true });
});

describe("the files of the voice dictation", () => {
  it("downloads, checks and installs them, saying how far it is", async () => {
    const s = store();
    expect([s.state(), s.byteLength]).toEqual(["missing", ARCHIVE.length + VOICE.length + TOKENS.length]);
    const seen: number[] = [];
    await install(s, { onProgress: (bytes) => seen.push(bytes) });
    expect(s.state()).toBe("active");
    expect(fs.readdirSync(s.dir).sort()).toEqual(["engine.node", "tokens.txt", "voice.onnx"]);
    expect(fs.readFileSync(path.join(s.dir, "voice.onnx")).equals(VOICE)).toBe(true);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(s.byteLength);
    expect(fs.readdirSync(root)).toEqual(["v1"]);
    await expect(s.checkEngine()).resolves.toBeUndefined();
  });

  it("goes on where it was after the connection drops", async () => {
    cutAt = 50_000;
    const s = store();
    await expect(install(s)).rejects.toThrow("No se pudo descargar el dictado");
    expect(s.state()).toBe("missing");
    cutAt = Infinity;
    asked = [];
    await install(s);
    expect(s.state()).toBe("active");
    expect(asked).toEqual([["/voice.onnx", "bytes=50000-"], ["/tokens.txt", undefined]]);
  });

  it("starts a file again when the server cannot go on from the middle", async () => {
    cutAt = 50_000;
    const s = store();
    await expect(install(s)).rejects.toThrow();
    cutAt = Infinity;
    ranges = false;
    await install(s);
    expect(fs.readFileSync(path.join(s.dir, "voice.onnx")).equals(VOICE)).toBe(true);
  });

  it("never installs a file that is not the expected one, and does not keep it", async () => {
    for (const wrong of [Buffer.from(VOICE).fill("x", 100, 200), Buffer.concat([VOICE, Buffer.from("more")])]) {
      served["/voice.onnx"] = wrong;
      const s = store();
      await expect(install(s)).rejects.toThrow("no coincide");
      expect([s.state(), fs.existsSync(path.join(`${s.dir}.part`, "voice.onnx"))]).toEqual(["missing", false]);
    }
    served["/voice.onnx"] = VOICE;
    await install(store());
  });

  it("stops and leaves nothing behind when it is cancelled", async () => {
    const cancel = new AbortController();
    const s = store();
    await expect(install(s, { cancel: cancel.signal, onProgress: (bytes) => { if (bytes > ARCHIVE.length) cancel.abort(); } })).rejects.toThrow("Descarga cancelada.");
    expect([s.state(), fs.readdirSync(root)]).toEqual(["missing", []]);
  });

  it("gives up on a connection that says nothing more", async () => {
    server.removeAllListeners("request");
    server.on("request", (_req, res) => { res.writeHead(200); res.write("x"); });
    await expect(install(store("v1", 100))).rejects.toThrow("No se pudo descargar el dictado");
  });

  it("notices missing or cut files, a version of another app and an engine that was changed", async () => {
    const s = store();
    await install(s);
    fs.writeFileSync(path.join(s.dir, "engine.node"), "ENGINE");
    expect(s.state()).toBe("active"); // same size
    await expect(s.checkEngine()).rejects.toThrow("no coincide");
    fs.writeFileSync(path.join(s.dir, "voice.onnx"), "short");
    expect(s.state()).toBe("damaged");
    await install(s); // «Reparar»
    expect(s.state()).toBe("active");
    await expect(s.checkEngine()).resolves.toBeUndefined();

    const next = store("v2");
    expect(next.state()).toBe("outdated");
    await install(next);
    expect(fs.readdirSync(root)).toEqual(["v2"]);
    await next.remove();
    expect([next.state(), fs.existsSync(root)]).toEqual(["missing", false]);
  });

  it("clears what a download of another day left halfway", async () => {
    cutAt = 50_000;
    await expect(install(store())).rejects.toThrow();
    const s = store();
    s.clean();
    expect([s.state(), fs.readdirSync(root)]).toEqual(["missing", []]);
  });
});

it("has files for the systems the app is published for, all pinned, and none for the rest", () => {
  for (const [platform, arch] of [["linux", "x64"], ["win32", "x64"]] as const) {
    const list = dictationParts(platform, arch)!;
    for (const part of list) {
      expect(part.url).toMatch(/^https:\/\//);
      for (const file of [part, ...part.files ?? []]) {
        expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(file.name).toMatch(/^[\w.-]+$/);
      }
    }
    expect(list.flatMap((p) => p.files ?? []).some((f) => f.name === "sherpa-onnx.node")).toBe(true);
  }
  expect(dictationParts("darwin", "arm64")).toBeNull();
});
