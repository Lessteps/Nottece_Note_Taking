// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { RELEASES_URL, type AppUpdateState } from "../lib/appUpdate";
import { AppUpdateNotice } from "./AppUpdateNotice";

let change: (state: AppUpdateState) => void;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const invoke = vi.fn(async (_method: string, _args?: unknown[]): Promise<unknown> => ({ ok: true }));
const mount = async (state: AppUpdateState) => {
  invoke.mockClear();
  invoke.mockImplementation(async (method) => (method === "app_update_state" ? state : { ok: true }));
  (window as unknown as { nv: unknown }).nv = { invoke, onAppUpdate: (cb: typeof change) => { change = cb; return () => undefined; } };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => { root.render(<AppUpdateNotice />); });
};
afterEach(() => { act(() => root.unmount()); container.remove(); });
const click = (name: string) => act(async () => { [...container.querySelectorAll("button")].find((b) => b.textContent!.trim() === name)!.click(); });
const called = (method: string) => invoke.mock.calls.filter(([m]) => m === method);

it("says nothing until there is a new version", async () => {
  await mount({ status: "none" });
  expect(container.textContent).toBe("");
  await act(async () => { change({ status: "ready", version: "0.3.0", needsPassword: false }); });
  expect(container.textContent).toContain("NoteVault 0.3.0 está lista. Se instala sola al cerrar la app.");
});

it("restarts now when asked", async () => {
  await mount({ status: "ready", version: "0.3.0", needsPassword: false });
  await click("Reiniciar ahora");
  expect(called("app_update_install")).toHaveLength(1);
});

it("warns when the system will ask for the password", async () => {
  await mount({ status: "ready", version: "0.3.0", needsPassword: true });
  expect(container.textContent).toContain("contraseña");
  expect(container.textContent).not.toContain("Se instala sola");
});

it("a copy that cannot update itself opens the download page", async () => {
  await mount({ status: "manual", version: "0.3.0" });
  await click("Descargar");
  expect(called("open_external")).toEqual([["open_external", [RELEASES_URL]]]);
});

it("can be put off, and comes back when the state changes", async () => {
  await mount({ status: "ready", version: "0.3.0", needsPassword: false });
  await click("Más tarde");
  expect(container.textContent).toBe("");
  await act(async () => { change({ status: "manual", version: "0.3.0" }); });
  expect(container.textContent).toContain("0.3.0");
});
