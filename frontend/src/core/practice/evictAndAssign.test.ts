import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { clearExerciseIndexCache, evictExerciseIndexPrefix, extractCardsSection, scanVault } from "./exerciseIndex.js";
import { parseCards } from "./cards.js";
import { AppState } from "../../api/appState.js";
import { notesApi } from "../../api/modules/notes.js";
import { hasVaultScan, vaultScan } from "../../api/vaultScan.js";

const tmpDirs: string[] = [];
function makeTmpVault(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-cache-test-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  clearExerciseIndexCache();
  while (tmpDirs.length) {
    const d = tmpDirs.pop()!;
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe("evictExerciseIndexPrefix & notes cache invalidation", () => {
  it("evictExerciseIndexPrefix only invalidates notes under the target folder", () => {
    const root = makeTmpVault();
    const aDir = path.join(root, "Programación", "Area", "1.1 Topic A");
    const bDir = path.join(root, "Programación", "Area", "1.2 Topic B");
    fs.mkdirSync(aDir, { recursive: true });
    fs.mkdirSync(bDir, { recursive: true });
    const aNote = path.join(aDir, "1.1 Topic A.md");
    const bNote = path.join(bDir, "1.2 Topic B.md");
    fs.writeFileSync(aNote, "---\ntitle: A1\n---\n# A1\n", "utf-8");
    fs.writeFileSync(bNote, "---\ntitle: B1\n---\n# B1\n", "utf-8");

    const first = scanVault(root, [aNote, bNote]);
    expect(first.notes.length).toBe(2);

    fs.writeFileSync(aNote, "---\ntitle: A2\n---\n# A2 updated\n", "utf-8");
    evictExerciseIndexPrefix(aDir);

    const second = scanVault(root, [aNote, bNote]);
    const aEntry = second.notes.find((n) => n.rel.endsWith("1.1 Topic A.md"));
    const bEntry = second.notes.find((n) => n.rel.endsWith("1.2 Topic B.md"));
    expect(aEntry?.frontmatter.title).toBe("A2");
    expect(bEntry?.frontmatter.title).toBe("B1");
  });

  it("notesApi.create_note invalidates vault scan cache so new notes immediately appear", () => {
    const root = makeTmpVault();
    const topicDir = path.join(root, "Programación", "Area", "1.1 New");
    fs.mkdirSync(topicDir, { recursive: true });
    const app = new AppState(root);

    vaultScan(app);
    expect(hasVaultScan(app.root)).toBe(true);

    notesApi(app).create_note("1.1 New", "Programación/Area/1.1 New");
    expect(hasVaultScan(app.root)).toBe(false);
  });

  it("extractCardsSection keeps only the Cards section while preserving identical parseCards output", () => {
    const note = [
      "---",
      "title: Demo",
      "---",
      "# Demo",
      "## Explanation",
      "A very long explanation paragraph ".repeat(120),
      "## Cards",
      "### T1 · definition",
      "**Q:** What is X?",
      "**A:** X is Y.",
      "### T2 · mistake",
      "**Q:** Why does Z fail?",
      "**A:** Because of W.",
      "## Extra",
      "Trailing notes that are not cards.",
    ].join("\n");

    const sliced = extractCardsSection(note);
    expect(sliced.length).toBeLessThan(note.length / 10);
    expect(parseCards(sliced)).toEqual(parseCards(note));
    expect(parseCards(sliced)).toHaveLength(2);
  });
});
