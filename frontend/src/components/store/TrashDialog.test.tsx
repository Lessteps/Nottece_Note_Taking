// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VaultTrash } from "../../lib/moduleCatalog";
import { useApp } from "../../store/app";
import { TrashDialog } from "./TrashDialog";

const VAULT = "/home/ana/Mi bóveda";
const STAMP = "2026-12-23 09-05-07";
let trash: VaultTrash;
let failure: string;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const invoke = vi.fn(async (method: string, _args?: unknown[]): Promise<unknown> => {
  if (method === "vault_trash") return structuredClone(trash);
  if (failure) throw new Error(`Error invoking remote method 'nv': ApiError: ${failure}`);
  trash = { vault: VAULT, modules: [], other: { files: 0, bytes: 0 } };
  return { ok: true };
});
beforeEach(async () => {
  trash = { vault: VAULT, modules: [{ id: "finanzas", stamp: STAMP, files: 2, bytes: 1200 }], other: { files: 3, bytes: 5000 } };
  failure = "";
  invoke.mockClear();
  useApp.setState({ toasts: [] });
  (window as unknown as { nv: unknown }).nv = { invoke };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => { root.render(<TrashDialog names={{}} onClose={() => undefined} />); });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
const click = (name: string) => act(async () => { [...container.querySelectorAll("button")].find((b) => b.textContent!.trim() === name)!.click(); });
const changes = () => invoke.mock.calls.filter(([m]) => m !== "vault_trash");
const toasts = () => useApp.getState().toasts.map((t) => t.text);

it("shows what each copy is, and what else is in the trash", () => {
  for (const text of [VAULT, "Datos de Finanzas", "23 de diciembre de 2026", "2 archivos · 1,2 KB", "3 archivos · 5 KB"]) expect(container.textContent).toContain(text);
});

it("restores with one click", async () => {
  await click("Restaurar");
  expect(changes()).toEqual([["vault_trash_restore", [VAULT, "finanzas", STAMP]]]);
  expect(toasts()).toEqual(["Los datos de Finanzas están de vuelta en la bóveda."]);
  expect(container.textContent).toContain("está vacía");
  expect(container.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
});

it("deleting for good asks first", async () => {
  await click("Eliminar");
  expect(container.textContent).toContain("No se puede deshacer");
  await click("Cancelar");
  expect(changes()).toEqual([]);
  await click("Eliminar");
  await click("Eliminar");
  expect(changes()).toEqual([["vault_trash_delete", [VAULT, "finanzas", STAMP]]]);
});

it("emptying asks first and says how much goes, everything included", async () => {
  await click("Vaciar papelera");
  expect(changes()).toEqual([]);
  expect(container.textContent).toContain("5 archivos · 6,2 KB");
  await click("Vaciar papelera");
  expect(changes()).toEqual([["vault_trash_empty", [VAULT, 5]]]);
});

it("shows why it could not be done, and keeps the list", async () => {
  failure = "Ya existe la carpeta Inglés/Fuentes.";
  await click("Restaurar");
  expect(container.querySelector('[role="alert"]')!.textContent).toBe(failure);
  expect(container.textContent).toContain("Datos de Finanzas");
  expect(toasts()).toEqual([]);
});
