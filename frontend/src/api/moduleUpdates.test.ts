import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepModulesUpdated } from "./moduleUpdates.js";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const outdated = (fails: number) => {
  const m = {
    pending: true,
    tries: 0,
    isOutdated: () => m.pending,
    update: async () => {
      m.tries += 1;
      if (m.tries <= fails) throw new Error("offline");
      m.pending = false;
    },
  };
  return m;
};

it("updates every outdated module and leaves the rest alone", async () => {
  const [a, b, current] = [outdated(0), outdated(0), outdated(0)];
  current.pending = false;
  await keepModulesUpdated([a, b, current], [1000]);
  expect([a.tries, b.tries, current.tries]).toEqual([1, 1, 0]);
  expect(vi.getTimerCount()).toBe(0);
});

it("without connection it retries later, waiting longer each time, until it works", async () => {
  const m = outdated(3);
  await keepModulesUpdated([m], [1000, 5000]);
  expect(m.tries).toBe(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(m.tries).toBe(2);
  await vi.advanceTimersByTimeAsync(4999);
  expect(m.tries).toBe(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(m.tries).toBe(3);
  await vi.advanceTimersByTimeAsync(5000); // the last wait repeats
  expect([m.tries, m.pending]).toEqual([4, false]);
  expect(vi.getTimerCount()).toBe(0);
});

it("one module that fails does not hold back the others", async () => {
  const [bad, good] = [outdated(1), outdated(0)];
  await keepModulesUpdated([bad, good], [1000]);
  expect([bad.pending, good.pending]).toEqual([true, false]);
});

it("stops when the user uninstalls the module that was waiting", async () => {
  const m = outdated(99);
  await keepModulesUpdated([m], [1000]);
  m.pending = false;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(m.tries).toBe(1);
});

it("leaves a cancelled update alone, and takes it up again when the user retries it and it fails", async () => {
  const m = Object.assign(outdated(1), { paused: false, isPaused: () => m.paused });
  await keepModulesUpdated([m], [1000, 5000]);
  m.paused = true; // cancelled during the first try
  await vi.advanceTimersByTimeAsync(1000);
  expect(m.tries).toBe(1);
  m.paused = false; // a manual update that failed without connection
  await vi.advanceTimersByTimeAsync(1000); // the wait did not grow meanwhile
  expect([m.tries, m.pending]).toEqual([2, false]);
  expect(vi.getTimerCount()).toBe(0);
});
