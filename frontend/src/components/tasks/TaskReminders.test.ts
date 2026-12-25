import { expect, it } from "vitest";
import type { Task } from "../../lib/types";
import { pendingReminders } from "./TaskReminders";

it("does not list the reminder of a task already done", () => {
  const task = (id: string, done: boolean) => ({ id, done, reminder: "2026-01-02T09:00", reminder_done: false }) as Task;
  expect(pendingReminders([task("a", true), task("b", false)]).map((t) => t.id)).toEqual(["b"]);
});
