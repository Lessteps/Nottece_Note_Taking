// Interactive quiz and true/false assessment panel for conceptual programming exercises.
// Parses statement lines into structured questions and updates the answer text with selections and justifications.

import { useState, useEffect, useMemo, useRef } from "react";
import { CheckCircle2, HelpCircle, ToggleLeft, PenLine } from "lucide-react";
import { cn } from "../ui";

export interface QuizQuestion {
  id: number;
  prompt: string;
  kind: "multiple_choice" | "true_false" | "open";
  options: Array<{ letter: string; text: string }>;
}

const OPEN_QUESTION_RE = /^(?:why|explain|describe|how|what|compare|justify|state|name)\b/i;

export function parseStatementQuestions(statement: string, isTrueFalse: boolean): QuizQuestion[] {
  const lines = statement.split("\n").map((l) => l.trim());
  const questions: QuizQuestion[] = [];
  let current: Partial<QuizQuestion> | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line) continue;

    // Never parse requirements / justification checklists as separate quiz questions
    if (/^\*{0,2}(?:what your .* must include|requirements|checklist|grading criteria|evaluation criteria)\s*:?\*{0,2}$/i.test(line)) {
      break;
    }

    // Detect question start: "1. What is..." or "**1.** ..." or "1) ..."
    const qMatch = /^(\*\*|\b)?(\d+)[\.\)](\*\*)?\s+(.*)/.exec(line);
    // Avoid mistaking code comments or options for question headers
    const optMatch = /^([A-Da-d])[\.\)]\s+(.*)/.exec(line);

    if (qMatch && !optMatch) {
      if (current && current.prompt) {
        questions.push(current as QuizQuestion);
      }
      const qNum = parseInt(qMatch[2]!, 10);
      const promptText = qMatch[4]!.replace(/\*\*/g, "").trim();
      const isOpen = isTrueFalse && OPEN_QUESTION_RE.test(promptText);
      current = {
        id: qNum,
        prompt: promptText,
        kind: isOpen ? "open" : isTrueFalse ? "true_false" : "multiple_choice",
        options: [],
      };
      continue;
    }

    if (optMatch && current && current.kind === "multiple_choice") {
      current.options = current.options || [];
      current.options.push({
        letter: optMatch[1]!.toUpperCase(),
        text: optMatch[2]!.trim(),
      });
      continue;
    }

    // Accumulate multi-line prompt if no options started yet
    if (current && (!current.options || current.options.length === 0)) {
      if (!line.startsWith("```") && !line.startsWith("#")) {
        current.prompt += " " + line;
      }
    }
  }

  if (current && current.prompt) {
    questions.push(current as QuizQuestion);
  }

  // Fallback for single-statement True/False exercises (e.g. a blockquote `> "..."` without a "1." prefix)
  if (questions.length === 0 && isTrueFalse && statement.trim()) {
    const quoted = lines
      .filter((l) => l.startsWith(">"))
      .map((l) => l.replace(/^>\s*/, ""))
      .join(" ")
      .trim();
    const prompt = quoted || lines.filter((l) => l && !l.startsWith("#")).join(" ").trim();
    if (prompt) {
      questions.push({ id: 1, prompt, kind: "true_false", options: [] });
    }
  }

  return questions;
}

interface UserChoice {
  verdict: string; // "A"|"B"|"C"|"D" or "Verdadero"|"Falso"
  reason: string;
}

function AutoGrowTextarea({
  value,
  disabled,
  placeholder,
  onChange,
}: {
  value: string;
  disabled: boolean;
  placeholder: string;
  onChange: (next: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Preserve nearest scrollable ancestor scrollTop so height="auto" measurement never jumps the viewport
    let scroller: HTMLElement | null = el.parentElement;
    while (scroller && scroller.scrollHeight <= scroller.clientHeight + 1) {
      scroller = scroller.parentElement;
    }
    const prevTop = scroller ? scroller.scrollTop : 0;
    el.style.height = "auto";
    el.style.height = `${Math.max(52, el.scrollHeight)}px`;
    if (scroller && scroller.scrollTop !== prevTop) {
      scroller.scrollTop = prevTop;
    }
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={2}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full overflow-hidden resize-none rounded-md border border-line bg-card px-2.5 py-1.5 text-[12.5px] leading-relaxed text-text placeholder:text-faint focus:border-accent focus:outline-none"
    />
  );
}

export function ConceptQuizPanel({
  statement,
  mode,
  value,
  disabled,
  onChange,
}: {
  statement: string;
  mode: string;
  value: string;
  disabled: boolean;
  onChange: (nextAnswer: string) => void;
}) {
  const isTrueFalse = mode === "pg_true_false" || mode === "true_false";
  const questions = useMemo(() => parseStatementQuestions(statement, isTrueFalse), [statement, isTrueFalse]);

  // Initialise local state parsed from `value`
  const [choices, setChoices] = useState<Record<number, UserChoice>>({});

  useEffect(() => {
    // Parse existing answer into choices if any (supporting multi-line justifications & open questions)
    const lines = value.split("\n");
    const map: Record<number, UserChoice> = {};
    let lastId: number | null = null;
    for (const l of lines) {
      const m = /^(\d+)[\.\)]\s*([A-Da-d]|Verdadero|Falso|True|False)\b(?:\s*[:—\-]\s*(.*))?/i.exec(l.trim());
      if (m) {
        const id = parseInt(m[1]!, 10);
        const rawV = m[2]!.toUpperCase();
        map[id] = {
          verdict: rawV === "TRUE" || rawV === "VERDADERO" ? "True" : rawV === "FALSE" || rawV === "FALSO" ? "False" : rawV,
          reason: m[3] || "",
        };
        lastId = id;
        continue;
      }
      const openM = /^(\d+)[\.\)]\s+(.*)/.exec(l.trim());
      if (openM) {
        const id = parseInt(openM[1]!, 10);
        map[id] = { verdict: "", reason: openM[2] || "" };
        lastId = id;
      } else if (lastId !== null && l.trim()) {
        map[lastId]!.reason = map[lastId]!.reason ? `${map[lastId]!.reason}\n${l}` : l;
      }
    }
    setChoices(map);
  // Read the saved answer once, on mount; afterwards this panel owns the text.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpdate = (id: number, verdict: string, reason: string) => {
    const next = { ...choices, [id]: { verdict, reason } };
    setChoices(next);

    // Serialize to standard text
    const serialized = questions
      .map((q) => {
        const c = next[q.id];
        if (!c) return null;
        if (q.kind === "open") {
          return c.reason.trim() ? `${q.id}. ${c.reason.trim()}` : null;
        }
        if (!c.verdict) return null;
        return `${q.id}. ${c.verdict}${c.reason.trim() ? ` — ${c.reason.trim()}` : ""}`;
      })
      .filter(Boolean)
      .join("\n\n");

    onChange(serialized);
  };

  if (questions.length === 0) {
    return (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        rows={5}
        placeholder="Write your answer and justification..."
        className="w-full rounded-xl border border-line bg-panel px-4 py-3 font-mono text-[13px] text-text focus:border-accent focus:outline-none"
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-card p-4">
      <div className="flex items-center justify-between border-b border-line pb-2">
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-accent-text">
          <HelpCircle size={14} /> {isTrueFalse ? "True / False Check" : "Multiple Choice (A–D)"}
        </span>
        <span className="text-[11.5px] text-faint">
          {questions.filter((q) => {
            const c = choices[q.id];
            if (!c) return false;
            return q.kind === "open" ? Boolean(c.reason.trim()) : Boolean(c.verdict);
          }).length}{" "}
          of {questions.length} answered
        </span>
      </div>

      <div className="flex flex-col gap-5">
        {questions.map((q) => {
          const current = choices[q.id] || { verdict: "", reason: "" };
          return (
            <div key={q.id} className="flex flex-col gap-2.5 rounded-lg border border-line/70 bg-panel/60 p-3.5">
              <div className="flex items-start gap-2">
                <span className="grid h-5 w-5 flex-none place-items-center rounded bg-accent-soft font-mono text-[11px] font-bold text-accent-text">
                  {q.id}
                </span>
                <p className="text-[13.5px] font-medium leading-snug text-text">{q.prompt}</p>
              </div>

              {q.kind === "multiple_choice" ? (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {q.options.map((opt) => {
                    const selected = current.verdict === opt.letter;
                    return (
                      <button
                        key={opt.letter}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleUpdate(q.id, opt.letter, current.reason)}
                        className={cn(
                          "flex items-start gap-2 rounded-lg border p-2.5 text-left text-[13px] transition-all",
                          selected
                            ? "border-accent bg-accent-soft/70 font-medium text-text shadow-sm"
                            : "border-line bg-surface hover:border-line-strong hover:bg-hover text-dim hover:text-text",
                          disabled && "cursor-not-allowed opacity-60",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-5 w-5 flex-none place-items-center rounded font-mono text-[11px] font-bold",
                            selected ? "bg-accent text-white" : "border border-line bg-card text-dim",
                          )}
                        >
                          {opt.letter}
                        </span>
                        <span className="min-w-0 flex-1 leading-snug">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              ) : q.kind === "true_false" ? (
                <div className="flex gap-2">
                  {(["True", "False"] as const).map((v) => {
                    const selected = current.verdict === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleUpdate(q.id, v, current.reason)}
                        className={cn(
                          "flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-[12.5px] font-semibold transition-all",
                          selected
                            ? v === "True"
                              ? "border-mint bg-mint/15 text-mint"
                              : "border-warn bg-warn/15 text-warn"
                            : "border-line bg-surface text-dim hover:bg-hover hover:text-text",
                          disabled && "cursor-not-allowed opacity-60",
                        )}
                      >
                        {selected ? <CheckCircle2 size={13} /> : <ToggleLeft size={13} />}
                        {v}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Justification / Open Answer input (auto-expanding multi-line; Shift+Enter adds a new line) */}
              <div className="mt-1 flex flex-col gap-1">
                <label className="text-[11.5px] text-faint flex items-center gap-1">
                  <PenLine size={11} />{" "}
                  {q.kind === "open"
                    ? "Your explanation (open answer):"
                    : "Brief justification (optional if answered below):"}
                </label>
                <AutoGrowTextarea
                  disabled={disabled}
                  value={current.reason}
                  onChange={(next) => handleUpdate(q.id, current.verdict, next)}
                  placeholder={
                    q.kind === "open"
                      ? "Write your explanation here... (Shift+Enter for new line)"
                      : "Briefly explain why you chose this answer... (Shift+Enter for new line)"
                  }
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
