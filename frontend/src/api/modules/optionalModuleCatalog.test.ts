import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppState } from "../appState.js";
import { optionalModulesApi } from "./optionalModules.js";

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-module-catalog-")); });
afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(root, { recursive: true, force: true });
});

it("informa que el paquete no está publicado sin instalar nada", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  const profile = path.join(root, "profile");
  const api = optionalModulesApi(new AppState(path.join(root, "vault")), profile);
  expect(api.optional_module_status().status).toBe("missing");
  expect(fetch).not.toHaveBeenCalled();
  await expect(api.optional_module_download()).rejects.toThrow("Este módulo aún no está disponible en el catálogo.");
  expect(fetch).toHaveBeenCalledWith(
    "https://github.com/Lessteps/Nottece_Note_Taking/releases/download/module-acta-reunion-v1/acta-reunion-v1.nvmodule",
    expect.anything(),
  );
  expect(fs.existsSync(path.join(profile, "module-packages"))).toBe(false);
});
