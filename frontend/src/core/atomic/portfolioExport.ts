/**
 * Public-safe Portfolio Exporter for Atomic Learning ("Proof of Mastery").
 * Exports mastered code solutions, strong open-ended explanations, resolved error sub-paths,
 * and gamification/progress telemetry into `<vaultRoot>/_portfolio/` ready for GitHub & GitHub Pages.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { PracticeAttemptStore } from "../practice/attempts.js";
import type { AtomicScanResult } from "./atomicTypes.js";
import { sanitizeFolderSegment } from "./atomicScaffold.js";

export interface PortfolioExerciseShowcase {
  noteId: string;
  title: string;
  mode: string;
  bestScore: number;
  attempts: number;
  mastered: boolean;
  answer: string;
  feedback: string;
  completedAt: string;
  isOpenExplanation: boolean;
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
    streakDays: number;
    level: number;
    totalXp: number;
  };
  gamification: AtomicScanResult["gamification"] | null;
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

function extFor(mode: string, language: string): string {
  if (mode === "pg_true_false" || mode === "pg_quiz" || mode === "explain" || mode === "trace") return "md";
  const l = (language || "python").toLowerCase();
  if (l.includes("typescript") || l === "ts") return "ts";
  if (l.includes("javascript") || l === "js") return "js";
  if (l.includes("sql")) return "sql";
  return "py";
}

function formatHours(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function exportAtomicPortfolio(
  vaultRoot: string,
  scan: AtomicScanResult,
): { portfolioDir: string; exportedFiles: number; snapshot: PortfolioSnapshot } {
  const attemptStore = new PracticeAttemptStore(vaultRoot);
  const portfolioDir = path.join(vaultRoot, "_portfolio");
  const dataDir = path.join(portfolioDir, "data");
  const solutionsDir = path.join(portfolioDir, "solutions");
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

  for (const area of scan.areas) {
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
        for (const ex of atom.exercises) {
          const rec = attemptStore.load(ex.noteId);
          // Pick best passing attempt (or highest scoring attempt >= 90 for showcase)
          const sorted = [...rec.attempts].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
          const best = sorted[0];
          const bestScore = best ? Number(best.score) || 0 : ex.bestScore ?? 0;
          const isOpen = ["pg_true_false", "pg_quiz", "explain", "pg_compare", "pg_classify"].includes(ex.mode);
          const answerText = best ? String(best.answer || "").trim() : "";

          if (ex.mastered) totalMasteredExercises += 1;

          exOut.push({
            noteId: ex.noteId,
            title: ex.title,
            mode: ex.mode,
            bestScore,
            attempts: ex.attempts,
            mastered: ex.mastered,
            answer: bestScore >= 90 ? answerText : "",
            feedback: best && bestScore >= 90 ? String(best.feedback || "") : "",
            completedAt: best ? String(best.at || "") : "",
            isOpenExplanation: isOpen,
          });

          // Write clean showcase file for mastered / high-score (>= 90) solutions & explanations
          if (bestScore >= 90 && answerText) {
            const areaSlug = sanitizeFolderSegment(area.area) || "area";
            const atomSlug = sanitizeFolderSegment(`A${String(atom.order).padStart(2, "0")}-${atom.title}`) || "atom";
            const exSlug = sanitizeFolderSegment(ex.title) || ex.noteId;
            const ext = extFor(ex.mode, atom.language);
            const targetDir = path.join(solutionsDir, areaSlug, atomSlug);
            fs.mkdirSync(targetDir, { recursive: true });
            const fileContent =
              ext === "md"
                ? [
                    `# ${ex.title}`,
                    "",
                    `- **Atom:** ${atom.title}`,
                    `- **Score:** ${bestScore}/100`,
                    `- **Mode:** \`${ex.mode}\``,
                    best?.at ? `- **Completed:** ${String(best.at).slice(0, 10)}` : "",
                    "",
                    "## Verified Explanation / Answer",
                    "",
                    answerText,
                    "",
                  ]
                    .filter((l) => l !== undefined)
                    .join("\n")
                : `${answerText}\n`;
            fs.writeFileSync(path.join(targetDir, `${exSlug}.${ext}`), fileContent, "utf-8");
            exportedFiles += 1;
          }
        }

        atomsOut.push({
          order: atom.order,
          title: atom.title,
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

  const snapshot: PortfolioSnapshot = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalAreas: scan.areas.length,
      totalAtoms,
      masteredAtoms,
      purpleMasteredAtoms,
      resolvedErrorSubPaths,
      totalMasteredExercises,
      totalPracticeSeconds,
      streakDays: scan.gamification?.streakDays ?? 0,
      level: scan.gamification?.level ?? 1,
      totalXp: scan.gamification?.totalXp ?? 0,
    },
    gamification: scan.gamification ?? null,
    areas: areasOut,
  };

  fs.writeFileSync(path.join(dataDir, "progress.json"), JSON.stringify(snapshot, null, 2) + "\n", "utf-8");
  exportedFiles += 1;

  // Generate clean public README.md summarizing verified mastery
  const readmeLines = [
    "# Proof of Mastery — Atomic Learning Portfolio",
    "",
    `> Automatically synced from NoteVault Atomic Learning · Last updated: \`${snapshot.generatedAt.slice(0, 10)}\``,
    "",
    "## Live Stats",
    "",
    `| Metric | Value |`,
    `|---|---|`,
    `| **Level & XP** | Level ${snapshot.summary.level} (${snapshot.summary.totalXp} XP) |`,
    `| **Daily Streak** | 🔥 ${snapshot.summary.streakDays} days |`,
    `| **Atoms Mastered (100/100)** | ${snapshot.summary.masteredAtoms} / ${snapshot.summary.totalAtoms} |`,
    `| **Purple Mastery (Level 2)** | ★ ${snapshot.summary.purpleMasteredAtoms} |`,
    `| **Error Sub-Paths Resolved** | ✓ ${snapshot.summary.resolvedErrorSubPaths} |`,
    `| **Mastered Exercises** | ${snapshot.summary.totalMasteredExercises} |`,
    `| **Total Practice Time** | ${formatHours(snapshot.summary.totalPracticeSeconds)} |`,
    "",
    "## Track Progress",
    "",
    ...areasOut.map(
      (a) => `- **${a.area}**: ${a.masteredAtoms}/${a.totalAtoms} Atoms mastered`,
    ),
    "",
    "---",
    "Browse verified code solutions and conceptual explanations inside [`solutions/`](./solutions/) or inspect [`data/progress.json`](./data/progress.json).",
    "",
  ];
  fs.writeFileSync(path.join(portfolioDir, "README.md"), readmeLines.join("\n"), "utf-8");
  exportedFiles += 1;

  return { portfolioDir, exportedFiles, snapshot };
}

export function buildPortfolioSetupPrompt(vaultRoot: string): string {
  const progressPath = path.join(vaultRoot, "_portfolio", "data", "progress.json").replace(/\\/g, "/");
  return [
    "# Build My Public Proof-of-Mastery GitHub Portfolio",
    "",
    "Create a public GitHub repository (e.g. `learning-portfolio`) with a clean, modern static web interface (Vite + React or clean HTML/CSS/JS ready for GitHub Pages) that showcases my verified learning progress, code solutions, conceptual explanations, resolved error sub-paths, and daily practice.",
    "",
    "## Data Source",
    `- Read the exported snapshot at \`${progressPath}\` (and mirror \`_portfolio/data/progress.json\` + \`_portfolio/solutions/\` into the repo).`,
    "",
    "## Required UI Features",
    "1. **Hero Dashboard:** Level, total XP, daily streak (`🔥`), total practice time, Atoms mastered (`100/100`), Purple Mastery (`★`), and resolved error sub-paths.",
    "2. **Interactive Curriculum Map:** Filter by Area & Phase showing each mastered Atom, time invested, and attempts.",
    "3. **Code & Conceptual Explanations Showcase:** Click any mastered exercise to view my verified `100/100` code solution OR my written open-ended conceptual explanation with syntax highlighting.",
    "4. **Daily Practice & Projects Section:** Showcase my ongoing daily katas and milestone projects.",
    "5. **GitHub Pages Deploy Workflow:** Include `.github/workflows/deploy.yml` so every `git push` automatically updates the live public portfolio site.",
    "",
    "Make the repo **public** on GitHub and give me the live URL when done.",
  ].join("\n");
}
