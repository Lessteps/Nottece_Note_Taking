// @vitest-environment jsdom
//
// The shared Modal: modal semantics, initial focus, focus trap, Escape and focus return.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Modal } from "./forms";

let host: HTMLDivElement;
let root: Root;
let opener: HTMLButtonElement;

const render = (el: ReactNode) => act(() => root.render(el));
const dialog = (name: string) => document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${name}"]`)!;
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

describe("Modal", () => {
  it("is announced as a modal dialog with its title", () => {
    render(<Modal title="Edit" onClose={() => {}}>text</Modal>);
    expect(dialog("Edit").getAttribute("aria-modal")).toBe("true");
  });

  it("takes the focus when it opens and gives it back when it closes", () => {
    render(<Modal title="Edit" onClose={() => {}}><input id="a" /></Modal>);
    expect(document.activeElement).toBe(dialog("Edit"));
    render(null);
    expect(document.activeElement).toBe(opener);
  });

  it("respects a field with autoFocus and still gives the focus back to the opener", () => {
    render(<Modal title="Edit" onClose={() => {}}><input id="a" autoFocus /></Modal>);
    expect(document.activeElement).toBe(byId("a"));
    render(null);
    expect(document.activeElement).toBe(opener);
  });

  it("does not move the focus when it renders again", () => {
    render(<Modal title="Edit" onClose={() => {}}><input id="a" /></Modal>);
    byId("a").focus();
    render(<Modal title="Edit" onClose={() => {}}><input id="a" /><p>more</p></Modal>);
    expect(document.activeElement).toBe(byId("a"));
  });

  it("keeps Tab and Shift+Tab inside, skipping what cannot take the focus", () => {
    render(<Modal title="Edit" onClose={() => {}} footer={<><button id="save">Save</button><button disabled>Off</button></>}><input id="a" /></Modal>);
    const close = dialog("Edit").querySelector<HTMLElement>('[aria-label="Cerrar"]')!;
    byId("save").focus();
    expect(press(byId("save"), "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(close);
    press(close, "Tab", { shiftKey: true });
    expect(document.activeElement).toBe(byId("save"));
  });

  it("goes to the last control with Shift+Tab right after opening", () => {
    render(<Modal title="Edit" onClose={() => {}} footer={<button id="save">Save</button>}>text</Modal>);
    press(dialog("Edit"), "Tab", { shiftKey: true });
    expect(document.activeElement).toBe(byId("save"));
  });

  it("leaves Tab to the browser between two inner controls", () => {
    render(<Modal title="Edit" onClose={() => {}} footer={<button id="save">Save</button>}><input id="a" /></Modal>);
    byId("a").focus();
    expect(press(byId("a"), "Tab").defaultPrevented).toBe(false);
  });

  it("Escape closes only the top modal and does not reach the screen behind", () => {
    const outer = vi.fn();
    const inner = vi.fn();
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    render(<Modal title="Outer" onClose={outer}><Modal title="Inner" onClose={inner}><input id="a" /></Modal></Modal>);
    press(byId("a"), "Escape");
    window.removeEventListener("keydown", behind);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    expect(behind).not.toHaveBeenCalled();
  });
});
