import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getRegistry, initRegistry, setRuntimeWeb } from "./registry.js";
import { webProvider } from "./webProvider.js";

let vault: string;
beforeAll(() => { vault = mkdtempSync(join(tmpdir(), "nv-web-")); });
afterAll(() => rmSync(vault, { recursive: true, force: true }));

it("without the browser there is nothing of it: not its methods, nor what the chat can do with it", () => {
  const app = initRegistry(vault);
  const mine = () => Object.keys(getRegistry()).filter((name) => /^web_/.test(name));
  const info = () => (getRegistry().app_info!() as { web_available: boolean }).web_available;
  const skills = () => app.skills().map((s) => s.id);
  expect([mine().length > 5, info(), skills().includes("web")]).toEqual([true, true, true]);
  app.web.task = { mark: "x", until: Date.now() + 60_000 };
  setRuntimeWeb(null);
  expect([mine(), info(), skills().includes("web")]).toEqual([[], false, false]);
  expect(app.web.task).toBeUndefined();
  expect(skills()).toContain("notas");
  setRuntimeWeb(webProvider);
  expect([mine().length > 5, info(), skills().includes("web")]).toEqual([true, true, true]);
});
