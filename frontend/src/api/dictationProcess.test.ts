import { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";

/** Like the real one: it cannot be killed until it has started. */
class Child extends EventEmitter {
  started = false;
  model: unknown;
  sent: { id: number }[] = [];
  spawn() { this.started = true; this.emit("spawn"); }
  postMessage(message: { id: number }) { this.sent.push(message); }
  kill() {
    if (this.started) setImmediate(() => this.emit("exit", 0));
    return this.started;
  }
}
const children: Child[] = [];
vi.mock("electron", () => ({
  BrowserWindow: { getAllWindows: () => [] },
  utilityProcess: { fork: (_file: string, args: string[]) => { const child = new Child(); child.model = JSON.parse(args[1]!) as unknown; children.push(child); return child; } },
}));
let state: "active" | "missing";
let voice: string;
vi.mock("./dictationStore", () => ({
  dictationEngine: () => [], dictationVoiceParts: () => [], voiceModel: (id: string) => ({ id }),
  DictationFiles: class {
    engine = { dir: "/x", checkEngine: async () => undefined };
    state = () => state;
    current = () => voice;
    voiceDir = () => "/v";
    byteLength = () => 1;
    voices = () => [];
    use = (id: string) => { voice = id; };
    removeAll = async () => { state = "missing"; };
    clean = () => undefined;
  },
}));
vi.mock("./registry", () => ({ setRuntimeDictation: () => undefined }));
const { dictationDelivery, prepareDictation, transcribe, useDictationVoice } = await import("../../electron/dictation");

const later = () => new Promise((ok) => setTimeout(ok, 20));
const uninstall = () => dictationDelivery.change("uninstall", null).then((s) => s.status);
const SOUND = new Float32Array(16_000);
beforeEach(async () => {
  if (state === "active") {
    children.at(-1)?.spawn();
    await uninstall();
  }
  state = "active";
  voice = "parakeet-v3";
  children.length = 0;
});

it("uninstalling while the engine is starting waits for it and closes it", async () => {
  const preparing = prepareDictation().catch(() => undefined);
  await later();
  const removed = uninstall();
  await later();
  children[0]!.spawn();
  const slow = new Promise<string>((ok) => setTimeout(() => ok("stuck"), 1000));
  expect(await Promise.race([removed, slow])).toBe("missing");
  await preparing;
  await expect(async () => transcribe(SOUND)).rejects.toThrow("no está instalado");
});

it("answers each recording, and an engine that closes halfway fails that one and starts again for the next", async () => {
  const first = transcribe(SOUND);
  await later();
  children[0]!.spawn();
  await later();
  children[0]!.emit("message", { id: children[0]!.sent[0]!.id, text: "hola" });
  expect(await first).toBe("hola");

  const second = transcribe(SOUND);
  await later();
  children[0]!.emit("exit", 1);
  await expect(second).rejects.toThrow("Puede faltar memoria");

  const third = transcribe(SOUND);
  await later();
  expect(children).toHaveLength(2);
  children[1]!.emit("exit", 1); // it does not even start
  await expect(third).rejects.toThrow("No se pudo abrir el motor");
});

it("after changing the voice, the next recording is heard by the new one", async () => {
  const first = transcribe(SOUND);
  await later();
  children[0]!.spawn();
  await later();
  children[0]!.emit("message", { id: children[0]!.sent[0]!.id, text: "hola" });
  await first;
  await useDictationVoice("moonshine-en");
  const second = transcribe(SOUND);
  await later();
  expect(children.map((c) => c.model)).toEqual([{ id: "parakeet-v3" }, { id: "moonshine-en" }]);
  children[1]!.spawn();
  await later();
  children[1]!.emit("message", { id: children[1]!.sent[0]!.id, text: "hello" });
  expect(await second).toBe("hello");
  await expect(useDictationVoice("other")).rejects.toThrow("desconocido");
});
