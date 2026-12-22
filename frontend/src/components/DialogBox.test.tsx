// @vitest-environment jsdom
//
// DialogBox: the focus behaviour that every modal dialog of the app shares.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { useShortcutsDialog } from "../store/panelToggles";
import { ShortcutsDialog } from "./notes/CommandPalette";
import { DialogBox } from "./ui";

let host: HTMLDivElement;
let root: Root;
let opener: HTMLButtonElement;

const render = (el: ReactNode) => act(() => root.render(el));
const byId = (id: string) => document.getElementById(id)!;
const press = (el: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => { el.dispatchEvent(e); });
  return e;
};

beforeEach(() => {
  host = document.createElement("div");
  opener = document.createElement("button");
  document.body.append(host, opener);
  root = createRoot(host);
  opener.focus();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  opener.remove();
});

describe("DialogBox", () => {
  it("is a modal dialog that takes the focus, keeps Tab inside and gives the focus back", () => {
    render(<DialogBox aria-label="Box" id="box"><button id="a">a</button><button id="b">b</button></DialogBox>);
    expect(byId("box").getAttribute("role")).toBe("dialog");
    expect(byId("box").getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(byId("box"));
    byId("b").focus();
    press(byId("b"), "Tab");
    expect(document.activeElement).toBe(byId("a"));
    render(null);
    expect(document.activeElement).toBe(opener);
  });

  it("with onEscape, Escape closes it and does not reach the screen behind", () => {
    const close = vi.fn();
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    render(<DialogBox aria-label="Box" id="box" onEscape={close} />);
    press(byId("box"), "Escape");
    window.removeEventListener("keydown", behind);
    expect(close).toHaveBeenCalledTimes(1);
    expect(behind).not.toHaveBeenCalled();
  });

  it("without onEscape, Escape goes on to whoever handles it", () => {
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    render(<DialogBox aria-label="Box" id="box" />);
    press(byId("box"), "Escape");
    window.removeEventListener("keydown", behind);
    expect(behind).toHaveBeenCalledTimes(1);
  });

  it("lets a field that already used Escape keep the dialog open", () => {
    const close = vi.fn();
    render(<DialogBox aria-label="Box" onEscape={close}><input id="a" onKeyDown={(e) => e.key === "Escape" && e.preventDefault()} /></DialogBox>);
    press(byId("a"), "Escape");
    expect(close).not.toHaveBeenCalled();
  });

  it("leaves the keys of a floating menu outside the box alone", () => {
    const close = vi.fn();
    render(<DialogBox aria-label="Box" onEscape={close}><button>a</button>{createPortal(<button id="menu">m</button>, document.body)}</DialogBox>);
    byId("menu").focus();
    expect(press(byId("menu"), "Tab").defaultPrevented).toBe(false);
    press(byId("menu"), "Escape");
    expect(document.activeElement).toBe(byId("menu"));
    expect(close).not.toHaveBeenCalled();
  });

  it("the shortcuts dialog uses it: focus on its button, Escape closes, focus returns", () => {
    render(<ShortcutsDialog />);
    act(() => useShortcutsDialog.getState().set(true));
    const box = document.querySelector('[role="dialog"]')!;
    expect(box.getAttribute("aria-modal")).toBe("true");
    expect(box.contains(document.activeElement)).toBe(true);
    press(document.activeElement!, "Escape");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

it("every modal dialog is built on DialogBox", () => {
  // Small popovers next to their button, not modals.
  const popovers = ["mentor/AtomicMentorHome.tsx", "mentor/PlanPageSlots.tsx"];
  const files = readdirSync(__dirname, { recursive: true, encoding: "utf8" })
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx") && f !== "ui.tsx" && !popovers.includes(f));
  expect(files.length).toBeGreaterThan(100);
  const source = (f: string): string => readFileSync(join(__dirname, f), "utf8");
  // A box that covers the whole window is a modal, even when nobody gave it the role.
  expect(files.filter((f) => /\bfixed inset-0\b/.test(source(f)) && !source(f).includes("<DialogBox"))).toEqual([]);
  // `[role="dialog"]` inside a selector does not count
  expect(files.filter((f) => /(?<!\[)role=("dialog"|\{[^}]*"dialog")/.test(source(f)))).toEqual([]);
});
