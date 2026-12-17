/**
 * Interactive In-Memory Git Branch & Commit Graph Simulator.
 * Lets learners safely practice `git checkout -b`, `git commit -m`, `git merge`, `git revert`,
 * `git status`, and `git log` without touching any real local repository.
 */

import { GitBranch, GitCommitHorizontal, Play, RotateCcw } from "lucide-react";
import { useState } from "react";

interface SimCommit {
  id: string;
  message: string;
  branch: string;
  parent: string | null;
}

const INITIAL_COMMITS: SimCommit[] = [
  { id: "c1a2b3", message: "chore: initial project setup", branch: "main", parent: null },
  { id: "d4e5f6", message: "feat(auth): add login endpoint", branch: "main", parent: "c1a2b3" },
];

export function GitBranchLab({ onUseAnswer }: { onUseAnswer?: (answer: string) => void }) {
  const [branches, setBranches] = useState<Record<string, string>>({ main: "d4e5f6" });
  const [head, setHead] = useState<string>("main");
  const [commits, setCommits] = useState<SimCommit[]>(INITIAL_COMMITS);
  const [command, setCommand] = useState("git checkout -b feat/safe-refactor");
  const [history, setHistory] = useState<string[]>(["$ git status -> On branch main (clean)"]);

  const runCommand = () => {
    const raw = command.trim();
    if (!raw) return;
    if (/--force|\b-f\b|reset\s+--hard/i.test(raw)) {
      setHistory((h) => [...h, `$ ${raw}`, "✖ Bloqueado por regla de seguridad: evita --force y reset --hard. Usa revert o una rama limpia."]);
      return;
    }

    const checkoutNew = raw.match(/^git\s+(?:checkout\s+-b|switch\s+-c)\s+([\w./-]+)$/i);
    if (checkoutNew) {
      const name = checkoutNew[1]!;
      const tip = branches[head] ?? commits[commits.length - 1]!.id;
      setBranches((b) => ({ ...b, [name]: tip }));
      setHead(name);
      setHistory((h) => [...h, `$ ${raw}`, `✓ Switched to a new branch '${name}' (at ${tip})`]);
      setCommand('git commit -m "feat: implement atomic change"');
      return;
    }

    const checkout = raw.match(/^git\s+(?:checkout|switch)\s+([\w./-]+)$/i);
    if (checkout) {
      const name = checkout[1]!;
      if (!branches[name]) {
        setHistory((h) => [...h, `$ ${raw}`, `✖ La rama '${name}' no existe.`]);
        return;
      }
      setHead(name);
      setHistory((h) => [...h, `$ ${raw}`, `✓ Switched to branch '${name}'`]);
      return;
    }

    const commitMatch = raw.match(/^git\s+commit\s+-m\s+["'](.+)["']$/i);
    if (commitMatch) {
      const msg = commitMatch[1]!;
      const parent = branches[head] ?? null;
      const nextId = Math.random().toString(16).slice(2, 8);
      setCommits((c) => [...c, { id: nextId, message: msg, branch: head, parent }]);
      setBranches((b) => ({ ...b, [head]: nextId }));
      setHistory((h) => [...h, `$ ${raw}`, `✓ [${head} ${nextId}] ${msg}`]);
      return;
    }

    const mergeMatch = raw.match(/^git\s+merge\s+([\w./-]+)$/i);
    if (mergeMatch) {
      const src = mergeMatch[1]!;
      if (!branches[src]) {
        setHistory((h) => [...h, `$ ${raw}`, `✖ Rama origen '${src}' no encontrada.`]);
        return;
      }
      const nextId = Math.random().toString(16).slice(2, 8);
      const msg = `merge: branch '${src}' into ${head}`;
      setCommits((c) => [...c, { id: nextId, message: msg, branch: head, parent: branches[head] ?? null }]);
      setBranches((b) => ({ ...b, [head]: nextId }));
      setHistory((h) => [...h, `$ ${raw}`, `✓ Merged '${src}' into '${head}' (${nextId})`]);
      return;
    }

    if (/^git\s+revert\s+HEAD$/i.test(raw)) {
      const tip = commits.find((c) => c.id === branches[head]);
      const nextId = Math.random().toString(16).slice(2, 8);
      const msg = `revert: "${tip?.message ?? "HEAD"}"`;
      setCommits((c) => [...c, { id: nextId, message: msg, branch: head, parent: branches[head] ?? null }]);
      setBranches((b) => ({ ...b, [head]: nextId }));
      setHistory((h) => [...h, `$ ${raw}`, `✓ Created safe revert commit ${nextId} on '${head}'`]);
      return;
    }

    if (/^git\s+(status|branch|log)/i.test(raw)) {
      const summary = `On branch ${head} | Branches: ${Object.keys(branches).join(", ")} | Commits: ${commits.length}`;
      setHistory((h) => [...h, `$ ${raw}`, summary]);
      return;
    }

    setHistory((h) => [
      ...h,
      `$ ${raw}`,
      "Comandos soportados: git checkout -b <rama>, git checkout <rama>, git commit -m \"msg\", git merge <rama>, git revert HEAD, git status",
    ]);
  };

  return (
    <div className="space-y-3" data-testid="git-branch-lab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-text">
          <GitBranch size={14} className="text-sky-400" />
          <span>Simulador Git Seguro · Rama activa: <code className="text-accent-text">{head}</code></span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setBranches({ main: "d4e5f6" });
              setHead("main");
              setCommits(INITIAL_COMMITS);
              setHistory(["$ git status -> On branch main (clean)"]);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-dim hover:text-text"
          >
            <RotateCcw size={11} /> Reiniciar árbol
          </button>
          {onUseAnswer && (
            <button
              type="button"
              onClick={() => onUseAnswer(history.join("\n"))}
              className="rounded-lg border border-accent/40 bg-accent/15 px-2.5 py-1 text-[11px] font-semibold text-accent-text hover:bg-accent/25"
            >
              Usar comandos como entrega
            </button>
          )}
        </div>
      </div>

      {/* Live Branch & Commit Tree */}
      <div className="space-y-1.5 rounded-lg border border-line bg-bg p-3">
        <div className="flex flex-wrap gap-1.5 pb-1">
          {Object.entries(branches).map(([name, tip]) => (
            <span
              key={name}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] ${
                name === head ? "border-sky-400 bg-sky-500/20 text-sky-200" : "border-line bg-card text-dim"
              }`}
            >
              <GitBranch size={10} /> {name} ({tip})
            </span>
          ))}
        </div>
        <div className="max-h-32 space-y-1 overflow-y-auto">
          {[...commits].reverse().map((c) => (
            <div key={c.id} className="flex items-center gap-2 font-mono text-[11px]">
              <GitCommitHorizontal size={12} className="shrink-0 text-accent-text" />
              <span className="text-sky-300">{c.id}</span>
              <span className="rounded bg-card px-1.5 text-[10px] text-dim">{c.branch}</span>
              <span className="truncate text-text">{c.message}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Command Input */}
      <div className="flex gap-2">
        <input
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              runCommand();
            }
          }}
          placeholder='git checkout -b feat/mi-rama'
          className="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-[12px] text-text focus:border-accent focus:outline-none"
        />
        <button
          type="button"
          onClick={runCommand}
          className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-accent-strong"
        >
          <Play size={11} /> Ejecutar
        </button>
      </div>

      <pre className="max-h-28 overflow-auto rounded-lg border border-line bg-bg/70 p-2.5 font-mono text-[11px] text-dim">
        {history.join("\n")}
      </pre>
    </div>
  );
}
