/**
 * Public-safe Portfolio Exporter for Atomic Learning ("Proof of Mastery").
 * Exports verified 100/100 code solutions, open-ended conceptual explanations,
 * Purple Mastery challenges, resolved error sub-paths, real projects,
 * gamification telemetry, README.md, and a ready-to-deploy GitHub Pages `index.html`
 * into `<vaultRoot>/_portfolio/` (or a dedicated public portfolio repo directory).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { todayIso } from "../dates.js";
import { PracticeAttemptStore } from "../practice/attempts.js";
import type { AtomicScanResult, AtomicUnit } from "./atomicTypes.js";
import { slugId } from "./atomicScaffold.js";

export type PortfolioExerciseSource = "core" | "remediation" | "purple_mastery";

export interface PortfolioExerciseShowcase {
  noteId: string;
  title: string;
  mode: string;
  source: PortfolioExerciseSource;
  bestScore: number;
  attempts: number;
  mastered: boolean;
  statement: string;
  answer: string;
  feedback: string;
  completedAt: string;
  isOpenExplanation: boolean;
  solutionPath: string;
}

export interface PortfolioProjectShowcase {
  title: string;
  area: string;
  summary: string;
  updatedAt: string;
}

export interface PortfolioSnapshot {
  generatedAt: string;
  summary: {
    totalAreas: number;
    totalAtoms: number;
    masteredAtoms: number;
    purpleMasteredAtoms: number;
    resolvedErrorSubPaths: number;
    totalMasteredExercises: number;
    totalPracticeSeconds: number;
    totalProjects: number;
    streakDays: number;
    level: number;
    totalXp: number;
  };
  gamification: AtomicScanResult["gamification"] | null;
  projects: PortfolioProjectShowcase[];
  areas: Array<{
    area: string;
    totalAtoms: number;
    masteredAtoms: number;
    phases: Array<{
      order: number;
      title: string;
      gate: string;
      atoms: Array<{
        order: number;
        title: string;
        language: string;
        gate: string;
        purpleMastered: boolean;
        totalSeconds: number;
        totalAttempts: number;
        remediationsMastered: number;
        exercises: PortfolioExerciseShowcase[];
      }>;
    }>;
  }>;
}

export interface ExportPortfolioOptions {
  /** Custom output directory (e.g., a dedicated public GitHub portfolio repo). Defaults to `<vaultRoot>/_portfolio`. */
  targetDir?: string;
  /** Optional allowlist of area names to export. Empty/undefined exports all areas. */
  includeAreas?: string[];
  /** Minimum score required to publish a solution/explanation. Defaults to 100 (verified mastery). */
  minScore?: number;
}

const OPEN_MODES = new Set([
  "pg_true_false",
  "pg_quiz",
  "pg_compare",
  "pg_classify",
  "explain",
  "find_error",
  "review",
  "trace",
]);

/** Maps exercise mode + language to a clean public file extension. */
export function extFor(mode: string, language: string): string {
  const m = (mode || "").toLowerCase();
  if (OPEN_MODES.has(m)) return "md";
  if (m === "commands") return "sh";
  if (m === "query") return "sql";

  const l = (language || "python").toLowerCase();
  if (l.includes("typescript") || l === "ts" || l === "tsx") return "ts";
  if (l.includes("javascript") || l === "js" || l === "jsx") return "js";
  if (l.includes("sql")) return "sql";
  if (l.includes("html")) return "html";
  if (l.includes("css")) return "css";
  if (l.includes("shell") || l.includes("bash") || l === "sh" || l.includes("powershell")) return "sh";
  if (l === "http") return "http";
  if (l === "text" || l === "markdown" || l === "md") return "md";
  return "py";
}

function commentPrefixFor(ext: string): { start: string; line: string; end: string } | null {
  switch (ext) {
    case "py":
    case "sh":
      return { start: "", line: "# ", end: "" };
    case "js":
    case "ts":
      return { start: "/**", line: " * ", end: " */" };
    case "sql":
      return { start: "", line: "-- ", end: "" };
    case "css":
      return { start: "/*", line: " * ", end: " */" };
    case "html":
      return { start: "<!--", line: "  ", end: "-->" };
    default:
      return null;
  }
}

/**
 * Strips local filesystem paths, potential API secrets, and personal emails
 * so exported portfolio artifacts are safe to publish in a public GitHub repository.
 */
export function sanitizePublicText(text: string): string {
  if (!text) return "";
  return text
    // Windows absolute user paths (e.g. C:\Users\name\... or C:/Users/name/...)
    .replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'`]+(?:[\\/][^\s"'`)]*)?/gi, "<local-path>")
    // macOS / Linux home paths
    .replace(/(?:\/Users|\/home)\/[^/\s"'`]+(?:\/[^\s"'`)]*)?/g, "<local-path>")
    // Common API key / token formats
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,})\b/g, "<redacted-secret>")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{16,}/gi, "$1<redacted-token>")
    // Personal emails (preserve obvious example.com placeholder emails used in exercises)
    .replace(/\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "<redacted-email>");
}

function extractExerciseStatement(vaultRoot: string, rel: string): string {
  if (!rel) return "";
  try {
    const abs = path.join(vaultRoot, rel);
    if (!fs.existsSync(abs)) return "";
    const raw = fs.readFileSync(abs, "utf-8").replace(/\r/g, "");
    const m = /##\s+Statement\s*\n([\s\S]*?)(?:\n##\s+|$)/i.exec(raw);
    if (!m || !m[1]) return "";
    return sanitizePublicText(m[1].trim()).slice(0, 900);
  } catch {
    return "";
  }
}

function collectSafeProjects(vaultRoot: string): PortfolioProjectShowcase[] {
  const projects: PortfolioProjectShowcase[] = [];
  const seen = new Set<string>();

  const scanProjectRoot = (rootDir: string, defaultArea: string) => {
    if (!fs.existsSync(rootDir)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(rootDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
      const projDir = path.join(rootDir, ent.name);
      const entrega = path.join(projDir, "04 Entrega.md");
      const readme = path.join(projDir, "README.md");
      const sourceFile = fs.existsSync(entrega) ? entrega : fs.existsSync(readme) ? readme : "";
      if (!sourceFile) continue;
      try {
        const raw = fs.readFileSync(sourceFile, "utf-8").replace(/\r/g, "");
        const body = raw.replace(/^---[\s\S]*?---\s*/, "").trim();
        if (body.length < 40) continue;
        const firstPara = body
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith("#") && !l.startsWith("-") && !l.startsWith("*"))
          .slice(0, 2)
          .join(" ");
        const stat = fs.statSync(sourceFile);
        const key = `${defaultArea}::${ent.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        projects.push({
          title: sanitizePublicText(ent.name),
          area: defaultArea,
          summary: sanitizePublicText(firstPara || body.slice(0, 220)).slice(0, 260),
          updatedAt: todayIso(stat.mtime),
        });
      } catch {
        // skip unreadable project
      }
    }
  };

  // Scan programming_practice/<area>/projects/*
  const ppRoot = path.join(vaultRoot, "Programación", "programming_practice");
  if (fs.existsSync(ppRoot)) {
    try {
      for (const areaDir of fs.readdirSync(ppRoot, { withFileTypes: true })) {
        if (!areaDir.isDirectory()) continue;
        scanProjectRoot(path.join(ppRoot, areaDir.name, "projects"), areaDir.name);
      }
    } catch {
      // ignore
    }
  }

  return projects.slice(0, 30);
}

function formatHours(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function buildStaticPortfolioHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Proof of Mastery — Atomic Learning Portfolio</title>
  <style>
    :root { --bg:#0b0f17; --card:#121826; --panel:#192235; --line:#27324a; --text:#eef2ff; --dim:#94a3b8; --accent:#6366f1; --ok:#22c55e; --purple:#a855f7; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
    .wrap { max-width: 1100px; margin: 0 auto; padding: 32px 20px 64px; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 1px solid var(--line); padding-bottom: 20px; margin-bottom: 24px; }
    h1 { margin: 0; font-size: 1.75rem; }
    .sub { color: var(--dim); font-size: 0.9rem; margin-top: 4px; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 24px; }
    .kpi { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; }
    .kpi-label { color: var(--dim); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi-val { font-size: 1.4rem; font-weight: 700; margin-top: 4px; }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
    .pill { background: var(--card); color: var(--dim); border: 1px solid var(--line); border-radius: 999px; padding: 6px 14px; cursor: pointer; font-size: 0.85rem; }
    .pill.active { background: var(--accent); color: #fff; border-color: var(--accent); }
    .area-card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 18px; margin-bottom: 16px; }
    .area-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
    .badge { font-size: 0.75rem; padding: 3px 9px; border-radius: 999px; background: var(--panel); border: 1px solid var(--line); color: var(--dim); }
    .badge.ok { color: var(--ok); border-color: rgba(34,197,94,.4); }
    .badge.purple { color: var(--purple); border-color: rgba(168,85,247,.5); }
    .atom { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; margin-top: 10px; }
    .ex-list { display: grid; gap: 8px; margin-top: 10px; }
    details { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; }
    summary { cursor: pointer; font-weight: 600; font-size: 0.9rem; display: flex; justify-content: space-between; gap: 8px; }
    pre { background: #070a10; border: 1px solid var(--line); border-radius: 8px; padding: 12px; overflow-x: auto; font-size: 0.85rem; white-space: pre-wrap; }
    .stmt { color: var(--dim); font-size: 0.85rem; margin: 8px 0; white-space: pre-wrap; }
    .empty { color: var(--dim); text-align: center; padding: 40px 16px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Proof of Mastery</h1>
        <div class="sub" id="updated">Loading verified Atomic Learning progress…</div>
      </div>
      <a href="./README.md" style="color:#a5b4fc;font-size:0.88rem;text-decoration:none;">View README.md →</a>
    </header>
    <section class="kpis" id="kpis"></section>
    <div class="filters" id="filters"></div>
    <main id="content"><div class="empty">Loading snapshot…</div></main>
  </div>
  <script>
    const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
    const fmt = (secs) => { const s = Math.max(0, Math.round(secs || 0)); if (s < 60) return s + "s"; const m = Math.floor(s / 60); return m < 60 ? m + "m" : Math.floor(m / 60) + "h " + (m % 60) + "m"; };
    let DATA = null;
    let ACTIVE = "ALL";
    function render() {
      if (!DATA) return;
      const sum = DATA.summary;
      document.getElementById("updated").textContent = "Verified Atomic Learning Portfolio · Updated " + (DATA.generatedAt || "").slice(0, 10);
      document.getElementById("kpis").innerHTML = [
        ["Level & XP", "Lv " + sum.level + " · " + sum.totalXp + " XP"],
        ["Streak", sum.streakDays + " days"],
        ["Atoms (100/100)", sum.masteredAtoms + " / " + sum.totalAtoms],
        ["Purple Mastery", "★ " + sum.purpleMasteredAtoms],
        ["Exercises Mastered", sum.totalMasteredExercises],
        ["Practice Time", fmt(sum.totalPracticeSeconds)],
      ].map(([l, v]) => '<div class="kpi"><div class="kpi-label">' + esc(l) + '</div><div class="kpi-val">' + esc(v) + '</div></div>').join("");

      const areaNames = ["ALL", ...DATA.areas.map((a) => a.area)];
      document.getElementById("filters").innerHTML = areaNames.map((n) =>
        '<button class="pill ' + (ACTIVE === n ? "active" : "") + '" data-a="' + esc(n) + '">' + esc(n === "ALL" ? "All Tracks" : n) + "</button>"
      ).join("");
      document.querySelectorAll(".pill").forEach((b) => b.addEventListener("click", () => { ACTIVE = b.dataset.a; render(); }));

      const shown = ACTIVE === "ALL" ? DATA.areas : DATA.areas.filter((a) => a.area === ACTIVE);
      const html = shown.map((a) => {
        const phasesHtml = a.phases.map((p) => {
          const atomsHtml = p.atoms.map((at) => {
            const verified = at.exercises.filter((e) => e.answer);
            const exHtml = verified.map((e) =>
              '<details><summary><span>' + esc(e.title) + '</span><span class="badge ok">' + e.bestScore + '/100 · ' + esc(e.mode) + '</span></summary>' +
              (e.statement ? '<div class="stmt">' + esc(e.statement) + '</div>' : '') +
              '<pre>' + esc(e.answer) + '</pre></details>'
            ).join("");
            return '<div class="atom"><div class="area-head"><strong>A' + String(at.order).padStart(2, "0") + " · " + esc(at.title) + '</strong><div>' +
              (at.purpleMastered ? '<span class="badge purple">★ Purple Mastery</span> ' : '') +
              '<span class="badge ' + (at.gate === "mastered" ? "ok" : "") + '">' + esc(at.gate) + ' · ' + fmt(at.totalSeconds) + '</span></div></div>' +
              (exHtml ? '<div class="ex-list">' + exHtml + '</div>' : '<div class="sub">No verified solutions exported yet.</div>') +
              '</div>';
          }).join("");
          return '<div style="margin-top:12px;"><div class="sub"><strong>Phase ' + String(p.order).padStart(2, "0") + " — " + esc(p.title) + '</strong></div>' + atomsHtml + '</div>';
        }).join("");
        return '<section class="area-card"><div class="area-head"><h2 style="margin:0;font-size:1.15rem;">' + esc(a.area) + '</h2><span class="badge">' + a.masteredAtoms + "/" + a.totalAtoms + " Atoms</span></div>" + phasesHtml + "</section>";
      }).join("");
      document.getElementById("content").innerHTML = html || '<div class="empty">No tracks exported yet.</div>';
    }
    fetch("./data/progress.json").then((r) => r.json()).then((d) => { DATA = d; render(); }).catch(() => {
      document.getElementById("content").innerHTML = '<div class="empty">Open via a static server or GitHub Pages to load <code>./data/progress.json</code>.</div>';
    });
  </script>
</body>
</html>
`;
}

export function exportAtomicPortfolio(
  vaultRoot: string,
  scan: AtomicScanResult,
  options: ExportPortfolioOptions = {},
): { portfolioDir: string; exportedFiles: number; snapshot: PortfolioSnapshot } {
  const attemptStore = new PracticeAttemptStore(vaultRoot);
  const portfolioDir = options.targetDir?.trim()
    ? path.resolve(options.targetDir.trim())
    : path.join(vaultRoot, "_portfolio");
  const dataDir = path.join(portfolioDir, "data");
  const solutionsDir = path.join(portfolioDir, "solutions");
  const minScore = options.minScore ?? 100;
  const allowAreas = options.includeAreas?.length
    ? new Set(options.includeAreas.map((a) => a.toLowerCase()))
    : null;

  // Clean solutions/ before re-exporting so renamed/deleted exercises leave zero orphans
  if (fs.existsSync(solutionsDir)) {
    fs.rmSync(solutionsDir, { recursive: true, force: true });
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(solutionsDir, { recursive: true });

  let exportedFiles = 0;
  let totalAtoms = 0;
  let masteredAtoms = 0;
  let purpleMasteredAtoms = 0;
  let resolvedErrorSubPaths = 0;
  let totalMasteredExercises = 0;
  let totalPracticeSeconds = 0;

  const areasOut: PortfolioSnapshot["areas"] = [];
  const filteredAreas = allowAreas
    ? scan.areas.filter((a) => allowAreas.has(a.area.toLowerCase()))
    : scan.areas;

  const exportUnitExercises = (
    unit: AtomicUnit,
    source: PortfolioExerciseSource,
    areaName: string,
    atomOrder: number,
    atomTitle: string,
    outList: PortfolioExerciseShowcase[],
  ) => {
    for (const ex of unit.exercises) {
      const rec = attemptStore.load(ex.noteId);
      const sorted = [...rec.attempts].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
      const best = sorted[0];
      const bestScore = best ? Number(best.score) || 0 : ex.bestScore ?? 0;
      const isOpen = OPEN_MODES.has((ex.mode || "").toLowerCase());
      const rawAnswer = best ? String(best.answer || "").trim() : "";
      const qualifies = bestScore >= minScore && Boolean(rawAnswer);
      const safeAnswer = qualifies ? sanitizePublicText(rawAnswer) : "";
      const safeFeedback = qualifies && best ? sanitizePublicText(String(best.feedback || "")) : "";
      const statement = qualifies ? extractExerciseStatement(vaultRoot, ex.rel) : "";

      if (ex.mastered && source === "core") totalMasteredExercises += 1;

      let solutionRel = "";
      if (qualifies) {
        const areaSlug = slugId(areaName);
        const atomSlug = `a${String(atomOrder).padStart(2, "0")}-${slugId(atomTitle).slice(0, 32)}`;
        const sourcePrefix = source === "core" ? "" : `${source}-`;
        const exSlug = `${sourcePrefix}${slugId(ex.title || ex.noteId).slice(0, 42)}`;
        const ext = extFor(ex.mode, unit.language);
        const targetDir = path.join(solutionsDir, areaSlug, atomSlug);
        fs.mkdirSync(targetDir, { recursive: true });

        let fileContent: string;
        if (ext === "md") {
          fileContent = [
            `# ${ex.title}`,
            "",
            `- **Atom:** ${atomTitle}`,
            `- **Track:** ${areaName}`,
            `- **Type:** \`${source}\` · \`${ex.mode}\``,
            `- **Verified Score:** ${bestScore}/100`,
            best?.at ? `- **Completed:** ${String(best.at).slice(0, 10)}` : "",
            ...(statement ? ["", "## Problem", "", statement] : []),
            "",
            "## Verified Explanation / Answer",
            "",
            safeAnswer,
            "",
          ]
            .filter((l) => l !== "")
            .join("\n")
            .replace(/\n## /g, "\n\n## ") + "\n";
        } else {
          const c = commentPrefixFor(ext);
          const headerLines: string[] = [];
          if (c) {
            if (c.start) headerLines.push(c.start);
            headerLines.push(`${c.line}Exercise: ${ex.title} (${bestScore}/100 · ${source})`);
            headerLines.push(`${c.line}Atom: ${atomTitle} | Track: ${areaName}`);
            if (statement) {
              const oneLine = statement.replace(/\s+/g, " ").slice(0, 180);
              headerLines.push(`${c.line}Task: ${oneLine}`);
            }
            if (c.end) headerLines.push(c.end);
            headerLines.push("");
          }
          fileContent = `${headerLines.join("\n")}${safeAnswer}\n`;
        }

        const fileName = `${exSlug}.${ext}`;
        fs.writeFileSync(path.join(targetDir, fileName), fileContent, "utf-8");
        solutionRel = `solutions/${areaSlug}/${atomSlug}/${fileName}`;
        exportedFiles += 1;
      }

      outList.push({
        noteId: ex.noteId,
        title: ex.title,
        mode: ex.mode,
        source,
        bestScore,
        attempts: ex.attempts,
        mastered: ex.mastered,
        statement,
        answer: safeAnswer,
        feedback: safeFeedback,
        completedAt: best ? String(best.at || "") : "",
        isOpenExplanation: isOpen,
        solutionPath: solutionRel,
      });
    }
  };

  for (const area of filteredAreas) {
    totalAtoms += area.totalAtoms;
    masteredAtoms += area.masteredAtoms;
    const phasesOut: PortfolioSnapshot["areas"][number]["phases"] = [];

    for (const phase of area.phases) {
      const atomsOut: PortfolioSnapshot["areas"][number]["phases"][number]["atoms"] = [];

      for (const atom of phase.atoms) {
        if (atom.purpleMastered) purpleMasteredAtoms += 1;
        const remMastered = (atom.remediations ?? []).filter((r) => r.gate === "mastered").length;
        resolvedErrorSubPaths += remMastered;
        totalPracticeSeconds += atom.totalSeconds ?? 0;

        const exOut: PortfolioExerciseShowcase[] = [];
        exportUnitExercises(atom, "core", area.area, atom.order, atom.title, exOut);

        for (const rem of atom.remediations ?? []) {
          exportUnitExercises(rem, "remediation", area.area, atom.order, atom.title, exOut);
        }
        if (atom.masteryUnit) {
          exportUnitExercises(atom.masteryUnit, "purple_mastery", area.area, atom.order, atom.title, exOut);
        }

        atomsOut.push({
          order: atom.order,
          title: atom.title,
          language: atom.language,
          gate: atom.gate,
          purpleMastered: Boolean(atom.purpleMastered),
          totalSeconds: atom.totalSeconds ?? 0,
          totalAttempts: atom.totalAttempts ?? 0,
          remediationsMastered: remMastered,
          exercises: exOut,
        });
      }

      phasesOut.push({
        order: phase.order,
        title: phase.title,
        gate: phase.gate,
        atoms: atomsOut,
      });
    }

    areasOut.push({
      area: area.area,
      totalAtoms: area.totalAtoms,
      masteredAtoms: area.masteredAtoms,
      phases: phasesOut,
    });
  }

  const projects = collectSafeProjects(vaultRoot);

  const snapshot: PortfolioSnapshot = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalAreas: filteredAreas.length,
      totalAtoms,
      masteredAtoms,
      purpleMasteredAtoms,
      resolvedErrorSubPaths,
      totalMasteredExercises,
      totalPracticeSeconds,
      totalProjects: projects.length,
      streakDays: scan.gamification?.streakDays ?? 0,
      level: scan.gamification?.level ?? 1,
      totalXp: scan.gamification?.totalXp ?? 0,
    },
    gamification: scan.gamification ?? null,
    projects,
    areas: areasOut,
  };

  fs.writeFileSync(path.join(dataDir, "progress.json"), JSON.stringify(snapshot, null, 2) + "\n", "utf-8");
  exportedFiles += 1;

  // Ready-to-host static web portfolio (GitHub Pages)
  fs.writeFileSync(path.join(portfolioDir, "index.html"), buildStaticPortfolioHtml(), "utf-8");
  exportedFiles += 1;

  fs.writeFileSync(path.join(portfolioDir, ".nojekyll"), "", "utf-8");
  exportedFiles += 1;

  // Generate clean public README.md summarizing verified mastery
  const readmeLines = [
    "# Proof of Mastery — Atomic Learning Portfolio",
    "",
    `> Automatically synced from NoteVault Atomic Learning · Last updated: \`${snapshot.generatedAt.slice(0, 10)}\``,
    "",
    "## Live Stats",
    "",
    "| Metric | Value |",
    "|---|---|",
    `| **Level & XP** | Level ${snapshot.summary.level} (${snapshot.summary.totalXp} XP) |`,
    `| **Daily Streak** | 🔥 ${snapshot.summary.streakDays} days |`,
    `| **Atoms Mastered (100/100)** | ${snapshot.summary.masteredAtoms} / ${snapshot.summary.totalAtoms} |`,
    `| **Purple Mastery (Level 2)** | ★ ${snapshot.summary.purpleMasteredAtoms} |`,
    `| **Error Sub-Paths Resolved** | ✓ ${snapshot.summary.resolvedErrorSubPaths} |`,
    `| **Mastered Exercises** | ${snapshot.summary.totalMasteredExercises} |`,
    `| **Projects Showcased** | ${snapshot.summary.totalProjects} |`,
    `| **Total Practice Time** | ${formatHours(snapshot.summary.totalPracticeSeconds)} |`,
    "",
    "## Track Progress",
    "",
    ...areasOut.map(
      (a) => `- **${a.area}**: ${a.masteredAtoms}/${a.totalAtoms} Atoms mastered`,
    ),
    ...(projects.length
      ? [
          "",
          "## Projects",
          "",
          ...projects.map((p) => `- **${p.title}** (${p.area}) — ${p.summary}`),
        ]
      : []),
    "",
    "---",
    "Open [`index.html`](./index.html) via GitHub Pages, browse verified solutions in [`solutions/`](./solutions/), or inspect [`data/progress.json`](./data/progress.json).",
    "",
  ];
  fs.writeFileSync(path.join(portfolioDir, "README.md"), readmeLines.join("\n"), "utf-8");
  exportedFiles += 1;

  return { portfolioDir, exportedFiles, snapshot };
}

export function buildPortfolioSetupPrompt(vaultRoot: string, targetDir?: string): string {
  const base = targetDir?.trim() ? path.resolve(targetDir.trim()) : path.join(vaultRoot, "_portfolio");
  const progressPath = path.join(base, "data", "progress.json").replace(/\\/g, "/");
  return [
    "# Build & Deploy My Public Proof-of-Mastery GitHub Portfolio",
    "",
    "Create or connect a **public** GitHub repository (e.g. `learning-portfolio`) so my verified learning progress is hosted live on GitHub Pages — completely separate from my private notes vault.",
    "",
    "## Data Source (Already Generated)",
    `- Snapshot JSON: \`${progressPath}\``,
    `- Static starter site: \`${path.join(base, "index.html").replace(/\\/g, "/")}\``,
    `- Verified solutions & explanations: \`${path.join(base, "solutions").replace(/\\/g, "/")}\``,
    "",
    "## Required Enhancements",
    "1. **Hero Dashboard:** Level, total XP, daily streak (`🔥`), total practice time, Atoms mastered (`100/100`), Purple Mastery (`★`), and resolved error sub-paths.",
    "2. **Interactive Curriculum Map:** Filter by Area & Phase showing each mastered Atom, time invested, and attempts.",
    "3. **Code & Conceptual Explanations Showcase:** Click any mastered exercise to view the problem statement, verified `100/100` code solution, or written conceptual explanation with syntax highlighting.",
    "4. **Projects Section:** Showcase the projects listed in `progress.json`.",
    "5. **GitHub Pages Deploy Workflow:** Include `.github/workflows/deploy.yml` so every `git push` automatically updates the live public portfolio site.",
    "",
    "Make the repo **public** on GitHub and give me the live URL when done.",
  ].join("\n");
}
