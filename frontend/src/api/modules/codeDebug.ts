// Runs and steps through the learner's code from the "Depurar" panel of the right column (programming spaces).

import {
  availableRuntimes,
  readInteractiveRun,
  runCode,
  startInteractiveRun,
  stopInteractiveRun,
  traceCode,
  writeInteractiveRun,
} from "../../core/codeDebugger.js";
import type { AppState } from "../appState.js";

const MAX_CODE = 200_000;

function checked(code: string): string {
  const text = String(code ?? "");
  if (text.length > MAX_CODE) throw new Error("El código es demasiado largo para ejecutarlo aquí.");
  return text;
}

export function codeDebugApi(_app: AppState) {
  return {
    code_runtimes(): Record<string, unknown> {
      return { items: availableRuntimes() };
    },

    async code_run(language: string, code: string, stdin = ""): Promise<Record<string, unknown>> {
      return { ...(await runCode(String(language), checked(code), { stdin: String(stdin ?? "") })) };
    },

    async code_trace(language: string, code: string, stdin = ""): Promise<Record<string, unknown>> {
      return { ...(await traceCode(String(language), checked(code), { stdin: String(stdin ?? "") })) };
    },

    code_term_start(language: string, code: string): Record<string, unknown> {
      return { ...startInteractiveRun(String(language), checked(code)) };
    },

    code_term_read(sessionId: string): Record<string, unknown> {
      return { ...readInteractiveRun(String(sessionId)) };
    },

    code_term_write(sessionId: string, line: string): Record<string, unknown> {
      return { ...writeInteractiveRun(String(sessionId), String(line ?? "")) };
    },

    code_term_stop(sessionId: string): Record<string, unknown> {
      return { ...stopInteractiveRun(String(sessionId)) };
    },
  };
}
