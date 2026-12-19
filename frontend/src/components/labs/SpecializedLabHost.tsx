/**
 * Automatically selects and renders the specialized interactive lab for an Atomic Learning atom
 * or Skill Gym drill (PostgreSQL PGlite, NoSQL Mongo JSON, FigCraft UX/UI, Live HTML/CSS UI,
 * HTTP Architecture Map, or Safe Git Branch Simulator).
 */

import { lazy, Suspense, useState } from "react";
export type GymLabKind = "code" | "live_ui" | "figcraft" | "sql" | "nosql" | "http_arch" | "git";

const SqlDatabaseLab = lazy(() => import("./SqlDatabaseLab").then((m) => ({ default: m.SqlDatabaseLab })));
const NoSqlDocumentLab = lazy(() => import("./NoSqlDocumentLab").then((m) => ({ default: m.NoSqlDocumentLab })));
const FigCraftLab = lazy(() => import("./FigCraftLab").then((m) => ({ default: m.FigCraftLab })));
const LiveUiLab = lazy(() => import("./LiveUiLab").then((m) => ({ default: m.LiveUiLab })));
const HttpArchitectureLab = lazy(() => import("./HttpArchitectureLab").then((m) => ({ default: m.HttpArchitectureLab })));
const GitBranchLab = lazy(() => import("./GitBranchLab").then((m) => ({ default: m.GitBranchLab })));

export function detectSpecializedLab(area: string, language: string, title = ""): GymLabKind | null {
  const txt = `${area} ${language} ${title}`.toLowerCase();
  if (txt.includes("nosql") || txt.includes("mongo")) {
    return "nosql";
  }
  if (txt.includes("sql") || txt.includes("database") || txt.includes("postgres") || txt.includes("sqlite")) {
    return "sql";
  }
  if (txt.includes("figma") || txt.includes("ux") || txt.includes("ui design") || txt.includes("interface design") || txt.includes("wireframe")) {
    return "figcraft";
  }
  if (txt.includes("html") || txt.includes("css") || txt.includes("atomic design")) {
    return "live_ui";
  }
  if (txt.includes("http") || txt.includes("client server") || txt.includes("networking") || txt.includes("backend fundamentals")) {
    return "http_arch";
  }
  if (txt.includes("git") || txt.includes("branch") || txt.includes("merge")) {
    return "git";
  }
  return null;
}

export function SpecializedLabHost({
  lab,
  initialCode,
  sqlSeed,
  nosqlSeed,
  collapsible = false,
  onUseAnswer,
}: {
  lab: GymLabKind;
  initialCode?: string;
  sqlSeed?: string;
  nosqlSeed?: { collection: string; docs: Record<string, unknown>[] };
  collapsible?: boolean;
  onUseAnswer?: (answer: string) => void;
}) {
  const [open, setOpen] = useState(!collapsible);
  if (lab === "code") return null;

  const label =
    lab === "sql"
      ? "PostgreSQL Sandbox (PGlite)"
      : lab === "nosql"
        ? "NoSQL Document Sandbox (Mongo JSON)"
        : lab === "figcraft"
          ? "FigCraft UX/UI Lab"
          : lab === "live_ui"
            ? "Live HTML & CSS Lab"
            : lab === "git"
              ? "Git Branch Simulator"
              : "Backend & HTTP Architecture Lab";

  return (
    <div className="space-y-2" data-testid={`specialized-lab-${lab}`}>
      {collapsible && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-[12px] font-semibold text-accent-text hover:bg-accent/20"
        >
          {open ? `Ocultar ${label}` : `Abrir ${label}`}
        </button>
      )}
      {open && (
        <Suspense
          fallback={
            <div className="rounded-xl border border-line bg-panel p-4 text-[12px] text-dim">
              Cargando {label}...
            </div>
          }
        >
          {lab === "sql" && <SqlDatabaseLab initialSql={initialCode} seedSql={sqlSeed} onUseAnswer={onUseAnswer} />}
          {lab === "nosql" && <NoSqlDocumentLab initialQuery={initialCode} seed={nosqlSeed} onUseAnswer={onUseAnswer} />}
          {lab === "figcraft" && <FigCraftLab onUseAnswer={onUseAnswer} />}
          {lab === "live_ui" && <LiveUiLab initialHtml={initialCode} onUseAnswer={onUseAnswer} />}
          {lab === "http_arch" && <HttpArchitectureLab onUseAnswer={onUseAnswer} />}
          {lab === "git" && <GitBranchLab onUseAnswer={onUseAnswer} />}
        </Suspense>
      )}
    </div>
  );
}
