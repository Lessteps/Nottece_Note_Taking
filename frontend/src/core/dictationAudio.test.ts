import { expect, it } from "vitest";
import { cutAtSilence } from "./dictationAudio";

const RATE = 16_000;
const voice = (seconds: number) => new Float32Array(RATE * seconds).map((_, i) => Math.sin(i / 5) * 0.5);

it("leaves a short recording whole", () => {
  const samples = voice(20);
  expect(cutAtSilence(samples)).toEqual([samples]);
});

it("cuts a long one in the pauses, losing nothing", () => {
  const samples = voice(60);
  samples.fill(0, RATE * 21, RATE * 21.5);
  const pieces = cutAtSilence(samples);
  expect(pieces.every((p) => p.length <= RATE * 25)).toBe(true);
  expect(pieces[0]!.length / RATE).toBeGreaterThanOrEqual(21);
  expect(pieces[0]!.length / RATE).toBeLessThanOrEqual(21.5);
  expect(pieces.reduce((n, p) => n + p.length, 0)).toBe(samples.length);
});
