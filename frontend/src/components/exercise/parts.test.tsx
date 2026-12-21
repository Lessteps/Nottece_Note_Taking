// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ReminderToggle } from "./parts";
import { useExercise } from "../../store/exercise";

describe("ReminderToggle", () => {
  it("is on by default and turning it off saves reminders: false", async () => {
    const saveProfile = vi.fn(async () => undefined);
    useExercise.setState({ profile: { goal: "salud", goal_note: "", weight_history: [] }, saveProfile });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<ReminderToggle />));
    const box = host.querySelector("[data-reminders-toggle]") as HTMLInputElement;
    expect(box.checked).toBe(true);
    await act(async () => box.click());
    expect(saveProfile).toHaveBeenCalledWith({ reminders: false });
    act(() => root.unmount());
  });
});
