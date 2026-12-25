import { homedir, tmpdir } from "node:os";
import { expect, it } from "vitest";
import { AppConfig } from "../api/appConfig.js";

it("never writes to the person's own folder", () => {
  expect(homedir().startsWith(tmpdir())).toBe(true);
  expect(AppConfig.get_chat_actions_file().startsWith(homedir())).toBe(true);
});
