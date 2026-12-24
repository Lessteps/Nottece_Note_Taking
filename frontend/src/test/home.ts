// The settings, the conversations and the journal of the app live in the home folder. A test never sees the real one:
// each file has its own, empty, and it is gone when it ends.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const home = mkdtempSync(join(tmpdir(), "nv-test-home-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
delete process.env.NV_E2E_HOME;

afterAll(() => rmSync(home, { recursive: true, force: true }));
