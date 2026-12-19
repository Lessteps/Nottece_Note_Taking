import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileCode,
  Loader2,
  Play,
  Square,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import type { CodeRun } from "../../lib/types";
import { cn } from "../ui";
import { highlightCode, normalizeLanguage } from "../../lib/markdown";

interface PracticeCodeEditorProps {
  value: string;
  onChange: (code: string, inserted: boolean) => void;
  language: string;
  disabled?: boolean;
  starterCode?: string;
  placeholder?: string;
  mode?: string;
  onImportFile?: () => Promise<void>;
}

const LINE_HEIGHT = 22;
const PAD_TOP = 10;
const PAD_BOTTOM = 10;

export function PracticeCodeEditor({
  value,
  onChange,
  language,
  disabled = false,
  starterCode = "",
  placeholder = "Escribe tu código aquí...",
  mode = "code",
  onImportFile,
}: PracticeCodeEditorProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [runOutcome, setRunOutcome] = useState<CodeRun | null>(null);
  const [showConsole, setShowConsole] = useState(true);
  const [copied, setCopied] = useState(false);
  const [copiedConsole, setCopiedConsole] = useState(false);
  const [copiedStarter, setCopiedStarter] = useState(false);
  const [stdin, setStdin] = useState("");
  const [showStdin, setShowStdin] = useState(false);
  const [activeLine, setActiveLine] = useState(0);
  const [caretCol, setCaretCol] = useState(0);
  const [termSessionId, setTermSessionId] = useState<string | null>(null);
  const [termChunks, setTermChunks] = useState<Array<{ kind: "stdout" | "stderr" | "input"; text: string }>>([]);
  const [termInput, setTermInput] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const termInputRef = useRef<HTMLInputElement>(null);
  const consoleScrollRef = useRef<HTMLDivElement>(null);
  const termSessionRef = useRef<string | null>(null);

  const normLang = useMemo(() => normalizeLanguage(language), [language]);
  const displayLangName = useMemo(() => {
    const map: Record<string, string> = {
      python: "Python",
      typescript: "TypeScript",
      javascript: "JavaScript",
      java: "Java",
      cpp: "C++",
      c: "C",
      rust: "Rust",
      sql: "SQL",
      go: "Go",
      bash: "Bash",
    };
    return map[normLang] || (normLang ? normLang.charAt(0).toUpperCase() + normLang.slice(1) : "Python");
  }, [normLang]);

  const updateCaret = (el: HTMLTextAreaElement) => {
    const textBefore = el.value.slice(0, el.selectionStart);
    const lineIndex = textBefore.split("\n").length - 1;
    const lastNewline = textBefore.lastIndexOf("\n");
    const colIndex = lastNewline === -1 ? textBefore.length : textBefore.length - lastNewline - 1;
    setActiveLine(lineIndex);
    setCaretCol(colIndex);
  };

  const keepCaretVisible = useCallback((el: HTMLTextAreaElement) => {
    updateCaret(el);
    const line = el.value.slice(0, el.selectionStart).split("\n").length - 1;
    const top = PAD_TOP + line * LINE_HEIGHT;
    const bottom = top + LINE_HEIGHT;
    const margin = LINE_HEIGHT * 2;
    if (top < el.scrollTop + margin) el.scrollTop = Math.max(0, top - margin);
    else if (bottom > el.scrollTop + el.clientHeight - margin) el.scrollTop = bottom - el.clientHeight + margin;
    const column = el.value.slice(el.value.lastIndexOf("\n", el.selectionStart - 1) + 1, el.selectionStart).length;
    const charWidth = 7.82;
    const caretX = 12 + column * charWidth;
    if (caretX < el.scrollLeft + 24) el.scrollLeft = Math.max(0, caretX - 24);
    else if (caretX > el.scrollLeft + el.clientWidth - 24) el.scrollLeft = caretX - el.clientWidth + 24;
    if (gutterRef.current) {
      gutterRef.current.scrollTop = el.scrollTop;
      gutterRef.current.scrollLeft = el.scrollLeft;
    }
    const overlay = el.parentElement?.querySelector("pre");
    if (overlay) { overlay.scrollTop = el.scrollTop; overlay.scrollLeft = el.scrollLeft; }
    if (activeLineBarRef.current) {
      activeLineBarRef.current.style.transform = `translateY(${-el.scrollTop}px)`;
    }
  }, []);

  const activeLineBarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeLineBarRef.current) {
      activeLineBarRef.current.style.transform = `translateY(${-(textareaRef.current?.scrollTop ?? 0)}px)`;
    }
  }, [activeLine]);

  const handleChange = (el: HTMLTextAreaElement, nextValue: string, inputType: string) => {
    const inserted = inputType ? inputType.startsWith("insert") : nextValue.length > value.length;
    onChange(nextValue, inserted);
    updateCaret(el);
    requestAnimationFrame(() => keepCaretVisible(el));
  };

  const highlightedHtml = useMemo(
    () => highlightCode(value || placeholder, normLang) + (value.endsWith("\n") ? " " : ""),
    [value, placeholder, normLang],
  );

  const lines = useMemo(() => Math.max(1, value.split("\n").length), [value]);
  const indentGuides = useMemo(
    () => value.split("\n").flatMap((line, lineIndex) => {
      const prefix = line.match(/^[ \t]+/)?.[0] ?? "";
      let columns = 0;
      for (const char of prefix) {
        columns = char === "\t" ? Math.ceil((columns + 1) / 4) * 4 : columns + 1;
      }
      return Array.from({ length: Math.floor(columns / 4) }, (_, level) => ({ lineIndex, level }));
    }),
    [value],
  );

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (gutterRef.current) {
      gutterRef.current.scrollTop = e.currentTarget.scrollTop;
    }
  };

  const handleCopyConsole = async () => {
    const text =
      termChunks.length > 0
        ? termChunks.map((c) => c.text).join("")
        : [runOutcome?.stdout || "", runOutcome?.stderr || ""].filter(Boolean).join("\n");
    if (!text) return;
    await copyText(text);
    setCopiedConsole(true);
    setTimeout(() => setCopiedConsole(false), 1800);
  };

  const handleCopyCode = async () => {
    if (!value) return;
    await copyText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleLoadStarter = () => {
    if (!starterCode) return;
    onChange(starterCode, false);
    setCopiedStarter(true);
    setTimeout(() => setCopiedStarter(false), 2000);
  };

  const handleClear = () => {
    if (disabled) return;
    onChange("", false);
    setRunOutcome(null);
  };

  // Stop any active interactive terminal session on unmount
  useEffect(() => {
    return () => {
      if (termSessionRef.current && typeof api.codeTermStop === "function") {
        void api.codeTermStop(termSessionRef.current).catch(() => {});
        termSessionRef.current = null;
      }
    };
  }, []);

  // Poll live output while an interactive terminal session is running
  useEffect(() => {
    if (!termSessionId) return;
    let alive = true;
    const poll = async () => {
      try {
        const snap = await api.codeTermRead(termSessionId);
        if (!alive) return;
        setTermChunks(snap.chunks);
        requestAnimationFrame(() => {
          if (consoleScrollRef.current) {
            consoleScrollRef.current.scrollTop = consoleScrollRef.current.scrollHeight;
          }
        });
        if (!snap.alive) {
          termSessionRef.current = null;
          setTermSessionId(null);
          setIsRunning(false);
          setRunOutcome({
            ok: (snap.exit_code ?? 0) === 0 && !snap.timed_out,
            stdout: snap.stdout,
            stderr: snap.stderr,
            exit_code: snap.exit_code,
            ms: snap.ms,
            timed_out: snap.timed_out,
            truncated: false,
            runtime: snap.runtime,
          });
        }
      } catch {
        if (!alive) return;
        termSessionRef.current = null;
        setTermSessionId(null);
        setIsRunning(false);
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 80);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [termSessionId]);

  const stopTerminal = useCallback(async () => {
    const sid = termSessionRef.current;
    if (!sid) return;
    termSessionRef.current = null;
    setTermSessionId(null);
    setIsRunning(false);
    try {
      await api.codeTermStop(sid);
    } catch {
      // ignore
    }
  }, []);

  const sendTerminalLine = useCallback(async () => {
    const sid = termSessionRef.current;
    if (!sid) return;
    const line = termInput;
    setTermInput("");
    setTermChunks((prev) => [...prev, { kind: "input", text: `${line}\n` }]);
    try {
      await api.codeTermWrite(sid, line);
    } catch {
      // ignore
    }
    requestAnimationFrame(() => termInputRef.current?.focus());
  }, [termInput]);

  const runCode = useCallback(async () => {
    if (isRunning) return;
    const codeToRun = value.trim();
    if (!codeToRun) {
      setRunOutcome({
        ok: false,
        stdout: "",
        stderr: "The editor is empty. Write code before running.",
        exit_code: 1,
        ms: 0,
        timed_out: false,
        truncated: false,
        runtime: language,
      });
      setShowConsole(true);
      return;
    }

    setIsRunning(true);
    setShowConsole(true);
    setRunOutcome(null);
    setTermChunks([]);
    setTermInput("");

    // Use real interactive terminal for Python / JavaScript / TypeScript whenever stdin drawer isn't explicitly pre-filled
    const canInteractive =
      normLang !== "sql" &&
      !stdin.trim() &&
      typeof api.codeTermStart === "function" &&
      typeof api.codeTermRead === "function";

    if (canInteractive) {
      try {
        const started = await api.codeTermStart(normLang, codeToRun);
        termSessionRef.current = started.sessionId;
        setTermSessionId(started.sessionId);
        requestAnimationFrame(() => termInputRef.current?.focus());
        return;
      } catch (e: any) {
        setIsRunning(false);
        setRunOutcome({
          ok: false,
          stdout: "",
          stderr: e?.message || String(e),
          exit_code: 1,
          ms: 0,
          timed_out: false,
          truncated: false,
          runtime: normLang,
        });
        return;
      }
    }

    try {
      const res = await api.codeRun(normLang, codeToRun, stdin);
      setRunOutcome(res);
    } catch (e: any) {
      setRunOutcome({
        ok: false,
        stdout: "",
        stderr: e?.message || String(e),
        exit_code: 1,
        ms: 0,
        timed_out: false,
        truncated: false,
        runtime: normLang,
      });
    } finally {
      setIsRunning(false);
    }
  }, [isRunning, value, normLang, stdin, language]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl+Enter or Cmd+Enter: Execute code
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void runCode();
      return;
    }

    if (disabled) return;

    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;

    // Smart Backspace
    if (e.key === "Backspace" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (start === end && start > 0) {
        const prevChar = value[start - 1];
        const nextChar = value[start];
        const pairs: Record<string, string> = {
          "(": ")",
          "[": "]",
          "{": "}",
          '"': '"',
          "'": "'",
          "`": "`",
        };

        // 1. Delete matching auto-closed pair
        if (prevChar && pairs[prevChar] && pairs[prevChar] === nextChar) {
          e.preventDefault();
          const nextVal = value.slice(0, start - 1) + value.slice(start + 1);
          onChange(nextVal, false);
          requestAnimationFrame(() => {
            el.selectionStart = el.selectionEnd = start - 1;
            keepCaretVisible(el);
          });
          return;
        }

        // 2. Soft tab unindent: if preceding characters on the line are spaces only
        const lineStart = value.lastIndexOf("\n", start - 1) + 1;
        const lineBeforeCaret = value.slice(lineStart, start);
        if (lineBeforeCaret.length > 1 && /^ +$/.test(lineBeforeCaret)) {
          e.preventDefault();
          const tabSize = 4;
          const remainder = lineBeforeCaret.length % tabSize;
          const deleteCount = remainder === 0 ? tabSize : remainder;
          const nextVal = value.slice(0, start - deleteCount) + value.slice(start);
          onChange(nextVal, false);
          requestAnimationFrame(() => {
            el.selectionStart = el.selectionEnd = start - deleteCount;
            keepCaretVisible(el);
          });
          return;
        }
      }
    }

    // Auto-closing brackets and quotes
    const autoPairs: Record<string, string> = {
      "(": ")",
      "[": "]",
      "{": "}",
      '"': '"',
      "'": "'",
      "`": "`",
    };
    if (autoPairs[e.key] && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const closeChar = autoPairs[e.key]!;
      if (start === end) {
        const prevChar = value[start - 1];
        const nextChar = value[start];
        const isQuote = e.key === '"' || e.key === "'" || e.key === "`";
        // Avoid auto-closing quotes inside words (e.g. apostrophes in English: don't)
        const inWord = isQuote && ((prevChar && /[a-zA-Z0-9_]/.test(prevChar)) || (nextChar && /[a-zA-Z0-9_]/.test(nextChar)));
        if (!inWord) {
          e.preventDefault();
          const nextVal = value.slice(0, start) + e.key + closeChar + value.slice(start);
          onChange(nextVal, true);
          requestAnimationFrame(() => {
            el.selectionStart = el.selectionEnd = start + 1;
            keepCaretVisible(el);
          });
          return;
        }
      } else {
        // Wrap selection in pair
        e.preventDefault();
        const selected = value.slice(start, end);
        const nextVal = value.slice(0, start) + e.key + selected + closeChar + value.slice(end);
        onChange(nextVal, true);
        requestAnimationFrame(() => {
          el.selectionStart = start + 1;
          el.selectionEnd = end + 1;
          keepCaretVisible(el);
        });
        return;
      }
    }

    // Overtyping closing brackets or quotes
    const closingChars = new Set([")", "]", "}", '"', "'", "`"]);
    if (closingChars.has(e.key) && start === end && value[start] === e.key && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      el.selectionStart = el.selectionEnd = start + 1;
      requestAnimationFrame(() => keepCaretVisible(el));
      return;
    }

    // Tab key: indent / unindent
    if (e.key === "Tab") {
      e.preventDefault();
      const tabStr = "    ";

      if (start === end) {
        // Single cursor position
        if (e.shiftKey) {
          // Unindent current line
          const lineStart = value.lastIndexOf("\n", start - 1) + 1;
          const currentLine = value.slice(lineStart, start);
          const spaces = currentLine.match(/^ {1,4}/);
          if (spaces) {
            const removeCount = spaces[0].length;
            const nextVal = value.slice(0, lineStart) + value.slice(lineStart + removeCount);
            onChange(nextVal, false);
            requestAnimationFrame(() => {
              el.selectionStart = el.selectionEnd = Math.max(lineStart, start - removeCount);
              keepCaretVisible(el);
            });
          }
        } else {
          // Indent 4 spaces
          const nextVal = value.slice(0, start) + tabStr + value.slice(end);
          onChange(nextVal, true);
          requestAnimationFrame(() => {
            el.selectionStart = el.selectionEnd = start + 4;
            keepCaretVisible(el);
          });
        }
      } else {
        // Multiline selection indent/unindent
        const lineStart = value.lastIndexOf("\n", start - 1) + 1;
        const lineEnd = value.indexOf("\n", end);
        const selEnd = lineEnd === -1 ? value.length : lineEnd;
        const selectedText = value.slice(lineStart, selEnd);
        const linesArr = selectedText.split("\n");

        if (e.shiftKey) {
          const unindented = linesArr.map((l) => l.replace(/^ {1,4}/, "")).join("\n");
          const nextVal = value.slice(0, lineStart) + unindented + value.slice(selEnd);
          onChange(nextVal, false);
        } else {
          const indented = linesArr.map((l) => tabStr + l).join("\n");
          const nextVal = value.slice(0, lineStart) + indented + value.slice(selEnd);
          onChange(nextVal, true);
        }
      }
      return;
    }

    // Auto-indent on Enter
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const lineStart = value.lastIndexOf("\n", start - 1) + 1;
      const currentLine = value.slice(lineStart, start);
      const match = currentLine.match(/^(\s+)/);
      let indent = match?.[1] ?? "";

      const prevChar = value[start - 1];
      const nextChar = value[start];

      // Enter between brackets: {|} -> creates indented newline and pushes closing bracket down
      if (
        (prevChar === "{" && nextChar === "}") ||
        (prevChar === "[" && nextChar === "]") ||
        (prevChar === "(" && nextChar === ")")
      ) {
        const nextVal =
          value.slice(0, start) + "\n" + indent + "    \n" + indent + value.slice(end);
        onChange(nextVal, true);
        requestAnimationFrame(() => {
          el.selectionStart = el.selectionEnd = start + 1 + indent.length + 4;
          keepCaretVisible(el);
        });
        return;
      }

      // Add extra indent if line ends with ':' (Python) or '{' (JS/TS/Java/C) or '('
      const trimmedBefore = currentLine.trimEnd();
      if (trimmedBefore.endsWith(":") || trimmedBefore.endsWith("{") || trimmedBefore.endsWith("(")) {
        indent += "    ";
      }

      const nextVal = value.slice(0, start) + "\n" + indent + value.slice(end);
      onChange(nextVal, true);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 1 + indent.length;
        keepCaretVisible(el);
      });
      return;
    }
  };

  const hasStarter = Boolean(starterCode && starterCode.trim() !== value.trim());

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-line-strong bg-card text-text shadow-sm transition-all focus-within:border-accent">
      {/* Editor Header / Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-md border border-line-strong bg-card px-2 py-0.5 text-[11px] font-mono font-medium text-accent-text">
            <FileCode size={12} />
            <span>{displayLangName}</span>
          </div>
          {mode && (
            <span className="hidden font-mono text-[10.5px] uppercase tracking-wider text-faint sm:inline">
              Mode: {mode}
            </span>
          )}
          {hasStarter && (
            <button
              type="button"
              disabled={disabled}
              onClick={handleLoadStarter}
              title="Cargar el código inicial o función dada en el enunciado"
              className={cn(
                "flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition",
                copiedStarter
                  ? "border-mint/50 bg-mint-soft text-mint"
                  : "border-accent/40 bg-accent-soft/40 text-accent-text hover:bg-accent-soft hover:border-accent disabled:opacity-50",
              )}
            >
              {copiedStarter ? <Check size={11} /> : <Download size={11} />}
              <span>{copiedStarter ? "¡Código cargado!" : "Cargar código del enunciado"}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onImportFile && (
            <button type="button" disabled={disabled} onClick={() => void onImportFile()} title="Insert a file into the solution" className="flex items-center gap-1 rounded-md border border-line-strong bg-card px-2 py-1 text-[11px] text-dim hover:bg-hover hover:text-text disabled:opacity-50">
              <Upload size={11} /> Import file
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyCode}
            title="Copy code to clipboard"
            className="flex items-center gap-1 rounded-md border border-line-strong bg-card px-2 py-1 text-[11px] text-dim hover:bg-hover hover:text-text"
          >
            {copied ? <Check size={12} className="text-mint" /> : <Copy size={12} />}
            <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
          </button>

          {!disabled && (
            <button
              type="button"
              onClick={handleClear}
              title="Clear editor"
              className="flex items-center gap-1 rounded-md border border-line-strong bg-card px-2 py-1 text-[11px] text-dim hover:bg-danger-soft hover:text-danger hover:border-danger/40"
            >
              <Trash2 size={12} />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowStdin(!showStdin)}
            title="Standard input (stdin) for the program"
            className={cn(
              "flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition",
              showStdin || stdin
                ? "border-accent/50 bg-accent-soft/40 text-accent-text"
                : "border-line-strong bg-card text-dim hover:bg-hover hover:text-text",
            )}
          >
            <span>stdin</span>
          </button>

          <button
            type="button"
            disabled={isRunning}
            onClick={() => void runCode()}
            title="Run code in sandbox (Ctrl+Enter)"
            className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1 text-[11.5px] font-semibold text-white shadow-sm transition hover:bg-accent-strong disabled:opacity-50"
          >
            {isRunning ? (
              <>
                <Loader2 size={12} className="animate-spin" />
                <span>Running…</span>
              </>
            ) : (
              <>
                <Play size={12} className="fill-current" />
                <span>Run <kbd className="hidden font-mono text-[9.5px] opacity-75 md:inline">(Ctrl+↵)</kbd></span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowConsole(!showConsole)}
            title={showConsole ? "Hide console" : "Show console"}
            className={cn(
              "flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition",
              runOutcome
                ? runOutcome.ok
                  ? "border-mint/50 bg-mint-soft/30 text-mint"
                  : "border-danger/50 bg-danger-soft/30 text-danger"
                : "border-line-strong bg-card text-dim hover:bg-hover hover:text-text",
            )}
          >
            <Terminal size={12} />
            {runOutcome && (
              <span className="hidden sm:inline">
                {runOutcome.ok ? "Exit 0" : `Exit ${runOutcome.exit_code ?? 1}`}
              </span>
            )}
            {showConsole ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          </button>
        </div>
      </div>

      {/* Optional stdin drawer */}
      {showStdin && (
        <div className="border-b border-line bg-panel px-4 py-2">
          <label htmlFor="practice-code-stdin" className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-faint">
            Standard input (stdin)
          </label>
          <p className="mb-1 text-xs text-dim">Enter one line per input() call.</p>
          <textarea
            id="practice-code-stdin"
            rows={3}
            value={stdin}
            onChange={(e) => setStdin(e.target.value)}
            placeholder="One response per line"
            className="w-full resize-y rounded-md border border-line-strong bg-surface px-2.5 py-1 font-mono text-[12px] text-text outline-none focus:border-accent"
          />
        </div>
      )}

      {/* Code Textarea & Gutter Area */}
      <div className="relative flex min-h-[260px] max-h-[500px] overflow-hidden bg-surface">
        {/* Line Numbers Gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-12 flex-none select-none overflow-hidden border-r border-line bg-panel text-right font-mono text-[11.5px] text-faint"
          style={{ paddingTop: PAD_TOP, paddingBottom: PAD_BOTTOM, lineHeight: `${LINE_HEIGHT}px` }}
        >
          {Array.from({ length: lines }, (_, i) => (
            <div
              key={i + 1}
              style={{ height: LINE_HEIGHT }}
              className={cn(
                "pr-2.5 transition-colors font-mono",
                i === activeLine ? "font-bold text-accent-text bg-accent-soft/40" : "text-faint"
              )}
            >
              {i + 1}
            </div>
          ))}
        </div>

        {/* Text Area */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {/* Active line highlight bar */}
          <div
            ref={activeLineBarRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 right-0 bg-accent-soft/25"
            style={{
              top: PAD_TOP + activeLine * LINE_HEIGHT,
              height: LINE_HEIGHT,
            }}
          />
          <pre aria-hidden="true" className="pointer-events-none absolute inset-0 m-0 overflow-hidden px-3 font-mono text-[13px] leading-[22px] text-text" style={{ paddingTop: PAD_TOP, paddingBottom: PAD_BOTTOM, whiteSpace: "pre", tabSize: 4 }}>
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-3 overflow-hidden" style={{ top: PAD_TOP, bottom: PAD_BOTTOM }}>
              {indentGuides.map(({ lineIndex, level }) => (
                <span
                  key={`${lineIndex}-${level}`}
                  className="absolute"
                  style={{
                    left: `${level * 4 + 2}ch`,
                    top: lineIndex * LINE_HEIGHT,
                    width: 1,
                    height: LINE_HEIGHT,
                    backgroundColor: level === Math.floor(caretCol / 4) - 1 && lineIndex === activeLine
                      ? "rgba(139, 124, 246, 0.45)"
                      : "rgba(145, 145, 155, 0.22)",
                  }}
                />
              ))}
            </div>
            <code className="nv-code-highlight" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
          </pre>
          <textarea
            ref={textareaRef}
            aria-label="Code editor"
            value={value}
            readOnly={disabled}
            onChange={(e) => handleChange(e.currentTarget, e.currentTarget.value, (e.nativeEvent as InputEvent).inputType ?? "")}
            onKeyUp={(e) => updateCaret(e.currentTarget)}
            onClick={(e) => updateCaret(e.currentTarget)}
            onSelect={(e) => updateCaret(e.currentTarget)}
            onScroll={(e) => {
              handleScroll(e);
              const pre = e.currentTarget.previousElementSibling as HTMLElement | null;
              if (pre) { pre.scrollTop = e.currentTarget.scrollTop; pre.scrollLeft = e.currentTarget.scrollLeft; }
              if (activeLineBarRef.current) {
                activeLineBarRef.current.style.transform = `translateY(${-e.currentTarget.scrollTop}px)`;
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            spellCheck={false}
            className="relative h-full w-full resize-y bg-transparent px-3 font-mono text-[13px] leading-[22px] text-transparent caret-text outline-none placeholder:text-faint selection:bg-accent/30"
            style={{ paddingTop: PAD_TOP, paddingBottom: PAD_BOTTOM, whiteSpace: "pre", tabSize: 4, minHeight: "260px" }}
          />
        </div>
      </div>

      {/* Editor Status Bar */}
      <div className="flex items-center justify-between border-t border-line bg-panel px-3.5 py-1 text-[11px] font-mono text-faint">
        <div className="flex items-center gap-3">
          <span>Ln {activeLine + 1}, Col {caretCol + 1}</span>
          <span className="hidden sm:inline">·</span>
          <span className="hidden sm:inline">Spaces: 4</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">UTF-8</span>
          <span className="font-medium text-dim">{displayLangName}</span>
        </div>
      </div>

      {/* Integrated Live Console Drawer */}
      {showConsole && (
        <div className="border-t border-line bg-card font-mono text-[12px]">
          <div className="flex items-center justify-between border-b border-line bg-panel px-3.5 py-1.5 text-[11px] text-dim">
            <div className="flex items-center gap-2">
              <Terminal size={12} className="text-accent-text" />
              <span className="font-semibold text-text">Output Console</span>
              {runOutcome && (
                <span
                  className={cn(
                    "flex items-center gap-1 rounded px-1.5 py-0.2 text-[10px] font-medium",
                    runOutcome.ok
                      ? "bg-mint-soft text-mint"
                      : "bg-danger-soft text-danger",
                  )}
                >
                  {runOutcome.ok ? <CheckCircle2 size={10} /> : <AlertCircle size={10} />}
                  {runOutcome.ok ? "Exit 0" : `Exit ${runOutcome.exit_code ?? 1}`}
                </span>
              )}
              {runOutcome && runOutcome.ms > 0 && (
                <span className="flex items-center gap-1 text-[10px] text-faint">
                  <Clock size={10} /> {runOutcome.ms}ms
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {termSessionId && (
                <button
                  type="button"
                  data-testid="practice-term-stop"
                  onClick={() => void stopTerminal()}
                  className="inline-flex items-center gap-1 rounded border border-danger/50 bg-danger/10 px-2 py-0.5 text-[10.5px] font-semibold text-danger hover:bg-danger/20"
                >
                  <Square size={9} className="fill-current" /> Stop
                </button>
              )}
              {(runOutcome || termChunks.length > 0) && (
                <button
                  type="button"
                  data-testid="practice-console-copy"
                  onClick={() => void handleCopyConsole()}
                  title="Copy console output"
                  className="inline-flex items-center gap-1 rounded border border-line-strong bg-card px-2 py-0.5 text-[10.5px] font-medium text-dim hover:bg-hover hover:text-text"
                >
                  {copiedConsole ? (
                    <>
                      <Check size={10} className="text-mint" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy size={10} /> Copy output
                    </>
                  )}
                </button>
              )}
              {(runOutcome || termChunks.length > 0) && !termSessionId && (
                <button
                  type="button"
                  onClick={() => {
                    setRunOutcome(null);
                    setTermChunks([]);
                  }}
                  title="Clear console output"
                  className="text-[10.5px] text-faint hover:text-text"
                >
                  Clear output
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowConsole(false)}
                title="Hide console"
                className="text-faint hover:text-text"
              >
                <ChevronDown size={12} />
              </button>
            </div>
          </div>

          <div
            ref={consoleScrollRef}
            onClick={() => {
              if (termSessionId) termInputRef.current?.focus();
            }}
            className="max-h-[220px] overflow-y-auto p-3.5 font-mono text-[12px] leading-relaxed"
          >
            {termSessionId ? (
              <div className="flex flex-col gap-1">
                {termChunks.length > 0 && (
                  <pre className="m-0 whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed">
                    {termChunks.map((ch, idx) => (
                      <span
                        key={idx}
                        className={
                          ch.kind === "stderr"
                            ? "text-danger"
                            : ch.kind === "input"
                              ? "font-semibold text-accent-text"
                              : "text-text"
                        }
                      >
                        {ch.text}
                      </span>
                    ))}
                  </pre>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendTerminalLine();
                  }}
                  className="flex items-center gap-1.5 pt-0.5"
                >
                  <span className="select-none font-bold text-accent-text">›</span>
                  <input
                    ref={termInputRef}
                    type="text"
                    data-testid="practice-term-input"
                    value={termInput}
                    onChange={(e) => setTermInput(e.target.value)}
                    placeholder="Type input and press Enter…"
                    autoFocus
                    className="flex-1 bg-transparent font-mono text-[12px] text-accent-text outline-none placeholder:text-faint/70"
                  />
                  <button
                    type="submit"
                    className="rounded border border-accent/40 bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-text hover:bg-accent hover:text-white"
                  >
                    Enter ↵
                  </button>
                </form>
              </div>
            ) : isRunning ? (
              <div className="flex items-center gap-2 text-accent-text">
                <Loader2 size={13} className="animate-spin" />
                <span>Starting interactive terminal…</span>
              </div>
            ) : termChunks.length > 0 ? (
              <pre className="m-0 whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed">
                {termChunks.map((ch, idx) => (
                  <span
                    key={idx}
                    className={
                      ch.kind === "stderr"
                        ? "text-danger"
                        : ch.kind === "input"
                          ? "font-semibold text-accent-text"
                          : "text-text"
                    }
                  >
                    {ch.text}
                  </span>
                ))}
              </pre>
            ) : runOutcome ? (
              <div className="space-y-2">
                {runOutcome.stdout ? (
                  <pre className="whitespace-pre-wrap text-text selection:bg-accent/30">
                    {runOutcome.stdout}
                  </pre>
                ) : null}

                {runOutcome.stderr ? (
                  <pre className="whitespace-pre-wrap text-danger selection:bg-danger/30">
                    {runOutcome.stderr}
                  </pre>
                ) : null}

                {!runOutcome.stdout && !runOutcome.stderr && (
                  <span className="italic text-faint">
                    (Code executed with no stdout or stderr output)
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between text-faint">
                <span>Press Run or Ctrl+Enter to run in the interactive terminal.</span>
                <span className="text-[11px] opacity-60">Shortcut: Ctrl+Enter</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
