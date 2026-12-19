// "Today" must be the LOCAL date. `new Date().toISOString().slice(0, 10)` is the UTC date: from 19:00 in UTC-5 it
// already says tomorrow (and in UTC+ zones a local midnight says yesterday). Use todayIso() from core/dates or lib/tasks.
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { todayIso } from "./dates.js";

const SRC = path.resolve(__dirname, "..");
// Pure calendar arithmetic on Date.UTC values: UTC is correct there.
// Also UTC on purpose: ids and backup-folder names, where a stable, timezone-independent value matters and nobody reads a date.
const ALLOWED = new Set(["core/mentor/goalDraft.ts", "api/modules/projectFolders.ts", "api/modules/topicRegenerate.ts"]);
// Any date/time text cut from toISOString(), even through .replace() chains, plus the split("T")[0] form.
const PATTERN = /toISOString\(\)\s*(?:\.replace\([^)]*\)\s*)*\.(?:slice|substring)\(0, ?\d+\)|toISOString\(\)\s*\.split\(["']T["']\)\[0\]/;

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("local dates", () => {
  it("no source derives a date from toISOString() (UTC)", () => {
    const offenders = sources(SRC)
      .filter((f) => !ALLOWED.has(path.relative(SRC, f).split(path.sep).join("/")))
      .filter((f) => PATTERN.test(fs.readFileSync(f, "utf-8")))
      .map((f) => path.relative(SRC, f));
    expect(offenders).toEqual([]);
  });

  it("todayIso uses the local calendar day", () => {
    expect(todayIso(new Date(2026, 11, 1, 23, 30))).toBe("2026-12-01");
  });

  it("parseIsoDate and parseIsoDatetime reject invalid calendar rollovers like 2026-02-31", async () => {
    const { parseIsoDate, parseIsoDatetime } = await import("./dates.js");
    expect(parseIsoDate("2026-02-31")).toBeNull();
    expect(parseIsoDate("2026-04-31")).toBeNull();
    expect(parseIsoDatetime("2026-02-31T10:00")).toBeNull();
    expect(parseIsoDatetime("2026-02-28T25:00")).toBeNull();
    expect(parseIsoDate("2026-02-28")).not.toBeNull();
  });
});
