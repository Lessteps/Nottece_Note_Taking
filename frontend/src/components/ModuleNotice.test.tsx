// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "../store/app";
import { ModuleNotice } from "./ModuleNotice";

let notices: { outdated: string[]; suggested: string[]; welcome: boolean };
let availability: (id: string, active: boolean) => void;
let onDownload: () => void;
const invoke = vi.fn(async (method: string, args: unknown[] = []): Promise<unknown> => {
  if (method === "official_module_notices") return notices;
  if (method === "official_package_status") return { status: "missing" };
  if (method === "official_modules_skip_welcome") notices = { ...notices, welcome: false };
  if (method === "official_package_download") onDownload();
  if (method === "official_package_download" && args[0] === "proyectos") notices = { ...notices, welcome: false };
  return { ok: true };
});
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const mount = async (next: typeof notices) => {
  notices = next;
  useApp.setState({ info: { api_version: 1, vault_name: "v", vault_path: "/v", theme: "dark" } });
  await act(async () => { root.render(<ModuleNotice />); });
};
beforeEach(() => {
  invoke.mockClear();
  onDownload = () => undefined;
  (window as unknown as { nv: unknown }).nv = {
    invoke,
    onModuleAvailability: (cb: typeof availability) => { availability = cb; return () => undefined; },
  };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent!.trim() === name)!;
const click = (el: HTMLElement) => act(async () => { el.click(); });
const downloads = () => invoke.mock.calls.filter(([m]) => m === "official_package_download").map(([, args]) => args![0]);

it("the first time it asks what to use, and installs only what was chosen", async () => {
  await mount({ outdated: [], suggested: [], welcome: true });
  expect(container.textContent).toContain("¿Qué quieres usar?");
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  const options = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  expect(options.map((o) => [o.parentElement!.textContent, o.checked])).toEqual(
    ["Ejercicio", "Finanzas", "Alimentación", "Proyectos", "Metas", "Hábitos", "Mentor", "Reproductor de inglés", "Navegador Web"].map((n) => [n, false]));
  expect(button("Instalar").disabled).toBe(true);
  await click(options[3]!);
  await click(options[1]!);
  await click(button("Instalar"));
  expect(downloads()).toEqual(["finanzas", "proyectos"]);
  expect(container.innerHTML).toBe("");
});

it("names as installed only what still is", async () => {
  await mount({ outdated: [], suggested: [], welcome: true });
  const text = (without: object) => { act(() => useApp.setState((s) => ({ info: { ...s.info!, ...without } }))); return container.textContent; };
  expect(text({})).toContain("Las notas, las tareas y el calendario ya vienen instalados.");
  expect(text({ tasks_available: false })).toContain("Las notas y el calendario ya vienen instalados.");
  expect(text({ notes_available: false })).toContain("El calendario ya viene instalado.");
});

it("does not install a module that was removed while another one was downloading", async () => {
  await mount({ outdated: [], suggested: [], welcome: true });
  const options = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  await click(options[0]!);
  await click(options[1]!);
  onDownload = () => { availability("finanzas", true); availability("finanzas", false); };
  await click(button("Instalar"));
  expect(downloads()).toEqual(["ejercicio"]);
});

it("can be skipped, without installing anything", async () => {
  await mount({ outdated: [], suggested: [], welcome: true });
  await click(button("Ahora no"));
  expect(invoke).toHaveBeenCalledWith("official_modules_skip_welcome", []);
  expect(downloads()).toEqual([]);
  expect(container.innerHTML).toBe("");
});

it("shows nothing when there is nothing to say", async () => {
  await mount({ outdated: [], suggested: [], welcome: false });
  expect(container.innerHTML).toBe("");
});
