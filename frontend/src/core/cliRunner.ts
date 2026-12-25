// Runs an AI command-line tool the person already has, as a plain chat: the prompt goes in through stdin, the answer
// comes out line by line, and nothing goes through a shell. Every run gets its own private temporary folder.
import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { AIError } from "./aiClient.js";

export type SpawnFn = (cmd: string, args: string[], opts: Record<string, unknown>) => ChildProcess;

/** What the tests replace. */
export interface CliDeps {
  spawn?: SpawnFn;
  exists?: (p: string) => boolean;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

export const isFile = (p: string): boolean => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** The absolute folders of PATH, in order. A relative one would depend on where the app was opened. */
export function pathDirs(deps: CliDeps = {}): string[] {
  const env = deps.env ?? process.env;
  const win = (deps.platform ?? process.platform) === "win32";
  const p = win ? path.win32 : path.posix;
  return (env.PATH ?? env.Path ?? "")
    .split(win ? ";" : ":")
    .map((d) => d.replace(/^"|"$/g, ""))
    .filter((d) => d && p.isAbsolute(d));
}

/** Creates the folder of one run (mkdtemp: atomic, 0700, ours) and always removes it. */
export async function withWorkDir<T>(label: string, prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  let dir: string;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  } catch (e) {
    throw new AIError(`No se pudo preparar la carpeta temporal de ${label}: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    return await fn(dir);
  } finally {
    fs.rm(dir, { recursive: true, force: true }, () => undefined);
  }
}

export interface CliRun {
  label: string;
  notFound: string;
  exe: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdin: string;
  timeoutS: number;
  signal?: AbortSignal;
  onLine: (line: string) => void;
  /** Also stop what the tool started: some are launchers of another process. */
  tree?: boolean;
  spawn?: SpawnFn;
}

export interface CliOutcome {
  aborted: boolean;
  code: number | null;
  stderr: string;
}

/** How to stop each tool that is running. */
const running = new Set<() => void>();

/** Closing the app: they run in their own group, so nothing else would stop them. */
export function stopAllCli(): void {
  for (const stop of [...running]) stop();
}

/** What a tool leaves running can keep its output open after it ends. This is how long (ms) it is waited for. */
const LEFTOVER_MS = 500;

export function runCli(run: CliRun): Promise<CliOutcome> {
  const spawnFn: SpawnFn = run.spawn ?? (nodeSpawn as unknown as SpawnFn);
  const win = process.platform === "win32";
  return new Promise<CliOutcome>((resolve, reject) => {
    if (run.signal?.aborted) return resolve({ aborted: true, code: null, stderr: "" });
    let child: ChildProcess;
    try {
      child = spawnFn(run.exe, run.args, {
        cwd: run.cwd, env: run.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, ...(run.tree && !win ? { detached: true } : {}),
      });
    } catch (e) {
      return reject(new AIError(`No se pudo ejecutar ${run.label}: ${e instanceof Error ? e.message : String(e)}`));
    }

    let stderr = "";
    let buffer = "";
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let endTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      clearTimeout(endTimer);
      running.delete(stopNow);
      // The rest of its group goes with it, also what ignores a polite stop.
      if (run.tree && !win) send("SIGKILL");
      run.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const send = (sig: NodeJS.Signals): void => {
      try {
        if (run.tree && child.pid) {
          if (win) nodeSpawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
          else process.kill(-child.pid, sig);
        } else child.kill(sig);
      } catch {
        try { child.kill(); } catch { /* already gone */ }
      }
    };
    const kill = (): void => {
      send("SIGTERM");
      if (killTimer === undefined) {
        killTimer = setTimeout(() => {
          send("SIGKILL");
          endTimer ??= setTimeout(() => end(null), LEFTOVER_MS);
        }, 500);
        killTimer.unref?.();
      }
    };
    const stopNow = (): void => { aborted = true; send("SIGKILL"); };
    running.add(stopNow);
    const timer = setTimeout(() => { timedOut = true; kill(); }, run.timeoutS * 1000);
    const onAbort = (): void => { aborted = true; kill(); };
    run.signal?.addEventListener("abort", onAbort, { once: true });

    const handle = (line: string): void => { if (line.trim()) run.onLine(line); };
    child.stdout?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk: string | Buffer) => {
      buffer += chunk.toString();
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        handle(buffer.slice(0, nl).replace(/\r$/, ""));
        buffer = buffer.slice(nl + 1);
      }
    });
    child.stderr?.on("data", (chunk: string | Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.stdin?.on("error", () => { /* it died before reading: 'close' explains it */ });

    child.on("error", (err: NodeJS.ErrnoException) => finish(() => {
      reject(new AIError(err.code === "ENOENT" ? run.notFound : `No se pudo ejecutar ${run.label}: ${err.message}`));
    }));
    const end = (code: number | null): void => finish(() => {
      child.stdout?.destroy?.();
      child.stderr?.destroy?.();
      handle(buffer);
      if (timedOut && !aborted) {
        return reject(new AIError(`${run.label} tardó más de ${Math.round(run.timeoutS)} s y se canceló.`, { transient: true }));
      }
      resolve({ aborted, code, stderr });
    });
    child.on("close", end);
    child.on("exit", (code: number | null) => {
      if (!aborted && !timedOut) clearTimeout(timer); // it finished in time, whatever it left open
      endTimer ??= setTimeout(() => end(code), LEFTOVER_MS);
    });

    try {
      child.stdin?.end(run.stdin, "utf8");
    } catch { /* covered by 'error'/'close' */ }
  });
}
