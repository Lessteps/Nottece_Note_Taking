// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "../../store/app";
import { VoiceButton } from "./VoiceButton";

const stop = vi.fn(async () => new Float32Array(16_000));
const cancel = vi.fn();
const record = vi.fn(async () => ({ stop, cancel }));
vi.mock("../../lib/voiceRecording", () => ({ recordVoice: () => record() }));

let heard: () => Promise<string>;
const invoke = vi.fn(async (method: string, _args?: unknown[]): Promise<unknown> => (method === "dictation_transcribe" ? heard() : { ok: true }));
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function Box({ limit }: { limit?: number }) {
  const [text, setText] = useState("Hola.");
  const area = useRef<HTMLTextAreaElement>(null);
  return <><textarea ref={area} value={text} onChange={(e) => setText(e.target.value)} /><VoiceButton box={area} setText={setText} limit={limit} /></>;
}
const button = () => container.querySelector("button");
const box = () => container.querySelector("textarea")!.value;
const click = () => act(async () => { button()!.click(); });
const toasts = () => useApp.getState().toasts.map((t) => t.text);
const mount = (limit?: number) => act(async () => { root.render(<Box limit={limit} />); });

beforeEach(() => {
  vi.clearAllMocks();
  heard = async () => "¿Qué tal?";
  window.nv = { invoke } as never;
  useApp.setState({ info: { dictation_available: true } as never, toasts: [] });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

it("is not there without the add-on, appears when it is installed and leaves when it is removed", async () => {
  useApp.setState({ info: {} as never });
  await mount();
  expect(button()).toBeNull();
  await act(async () => useApp.getState().setOptionalModuleAvailable("dictado", true));
  expect(button()!.title).toBe("Dictar por voz");
  await click();
  await act(async () => useApp.getState().setOptionalModuleAvailable("dictado", false));
  expect(button()).toBeNull();
  expect(cancel).toHaveBeenCalled(); // the microphone does not stay on
});

it("writes what was said after what was there, and sends nothing", async () => {
  await mount();
  await click();
  expect(button()!.title).toBe("Terminar de dictar");
  expect(invoke.mock.calls.map(([m]) => m)).toEqual(["dictation_prepare"]);
  await click();
  expect(box()).toBe("Hola. ¿Qué tal?");
  expect(button()!.title).toBe("Dictar por voz");
  expect(document.activeElement).toBe(container.querySelector("textarea"));
  expect(invoke.mock.calls[1]).toEqual(["dictation_transcribe", [expect.any(Float32Array)]]);
});

it("says so when it heard nothing, when it fails and when there is no microphone", async () => {
  await mount();
  heard = async () => "";
  await click();
  await click();
  heard = async () => { throw new Error("Error invoking remote method 'nv': ApiError: Falta memoria."); };
  await click();
  await click();
  record.mockRejectedValueOnce(new Error("NotAllowedError"));
  await click();
  expect(toasts()).toEqual([
    "No se oyó nada. Acércate al micrófono e inténtalo otra vez.",
    "Falta memoria.",
    "No se pudo usar el micrófono. Revisa que esté conectado y que tu sistema permita usarlo.",
  ]);
  expect([box(), button()!.title]).toEqual(["Hola.", "Dictar por voz"]);
});

it("ends by itself at two minutes", async () => {
  vi.useFakeTimers();
  await mount();
  await click();
  await act(async () => { await vi.advanceTimersByTimeAsync(119_000); });
  expect(stop).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(stop).toHaveBeenCalledTimes(1);
  expect(box()).toBe("Hola. ¿Qué tal?");
});

it("ends when its chat goes out of sight, so the microphone does not stay on", async () => {
  vi.useFakeTimers();
  await mount();
  await click();
  button()!.checkVisibility = () => false;
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(stop).toHaveBeenCalledTimes(1);
  expect(box()).toBe("Hola. ¿Qué tal?");
});

it("respects the limit of the box", async () => {
  await mount(8);
  await click();
  await click();
  expect(box()).toBe("Hola. ¿Q");
});
