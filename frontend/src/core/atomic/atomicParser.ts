/**
 * Pure parser for Atomic Learning `atom.md` files.
 */

import { parseFrontmatter } from "../frontmatter";

export interface ParsedAtomFile {
  id: string;
  order: number;
  title: string;
  phaseId: string;
  area: string;
  language: string;
  prerequisites: string[];
  concept: string;
  exampleCode: string;
  exampleLang: string;
  exampleOutput: string;
  exampleExplanation: string;
  pitfall: string;
  sourceErrorIds?: string[];
  purpleMasteredFlag?: boolean;
}

function extractSections(body: string): Map<string, string> {
  const map = new Map<string, string>();
  let current: string | null = null;
  let buf: string[] = [];
  let inFence = false;

  for (const line of body.replace(/\r/g, "").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const m = !inFence ? /^##\s+(.+)$/.exec(line) : null;
    if (m && m[1]) {
      if (current) map.set(current, buf.join("\n").trim());
      current = m[1].trim().toLowerCase();
      buf = [];
      continue;
    }
    if (current) buf.push(line);
  }
  if (current) map.set(current, buf.join("\n").trim());
  return map;
}

function firstFencedBlock(text: string): { lang: string; code: string; rest: string } {
  const re = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/;
  const m = re.exec(text);
  if (!m) return { lang: "", code: "", rest: text.trim() };
  const lang = (m[1] ?? "").trim();
  const code = (m[2] ?? "").replace(/\s+$/, "");
  const rest = (text.slice(0, m.index) + text.slice(m.index + m[0].length)).trim();
  return { lang, code, rest };
}

export function parseOrderPrefix(name: string, fallback = 999): number {
  const m = /^(?:Phase|A|Atom|R)?\s*0*(\d+)/i.exec(name.trim());
  return m && m[1] ? Number.parseInt(m[1], 10) : fallback;
}

export function stripOrderPrefix(name: string): string {
  return name.replace(/^(?:Phase|A|Atom|R)\s*\d+\s*[-—–:]\s*/i, "").trim() || name.trim();
}

export function parseAtomMarkdown(raw: string, fallbackTitle: string, fallbackOrder = 1): ParsedAtomFile {
  const [fm, body] = parseFrontmatter(raw);
  const secs = extractSections(body);

  const exampleRaw = secs.get("example") ?? secs.get("worked example") ?? "";
  const exBlock = firstFencedBlock(exampleRaw);

  const outputRaw = secs.get("expected output") ?? secs.get("output") ?? "";
  const outBlock = firstFencedBlock(outputRaw);

  const prereqRaw = fm["prerequisites"];
  const prerequisites = Array.isArray(prereqRaw) ? prereqRaw.map((x) => String(x)) : [];

  const errIdsRaw = fm["source_error_ids"];
  const sourceErrorIds = Array.isArray(errIdsRaw) ? errIdsRaw.map((x) => String(x)).filter(Boolean) : [];
  const purpleMasteredFlag = fm["purple_mastered"] === true || String(fm["purple_mastered"]).toLowerCase() === "true";

  const title = String(fm["title"] ?? fallbackTitle).trim() || fallbackTitle;
  const orderVal = Number(fm["order"]);
  const order = Number.isFinite(orderVal) && orderVal > 0 ? orderVal : fallbackOrder;
  const language = String(fm["language"] ?? exBlock.lang ?? "python").trim() || "python";

  return {
    id: String(fm["atom_id"] ?? fm["id"] ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-")).trim(),
    order,
    title,
    phaseId: String(fm["phase_id"] ?? "").trim(),
    area: String(fm["area"] ?? "").trim(),
    language,
    prerequisites,
    concept: secs.get("concept") ?? "",
    exampleCode: exBlock.code,
    exampleLang: exBlock.lang || language,
    exampleOutput: outBlock.code || outputRaw,
    exampleExplanation: exBlock.rest,
    pitfall: secs.get("common pitfall") ?? secs.get("pitfall") ?? "",
    ...(sourceErrorIds.length ? { sourceErrorIds } : {}),
    ...(purpleMasteredFlag ? { purpleMasteredFlag: true } : {}),
  };
}
