import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Copies a directory tree with plain `mkdir` + `copyFileSync`.
 *
 * Used instead of `fs.cpSync(src, dst, { recursive: true })`: on Windows with Node 22.23 that call exits the whole process silently when
 * copying the `Matemáticas` knowledge-base tree (no JS error; vitest reports "Worker exited unexpectedly with exit code 3221226505").
 * Copying the same tree file by file works.
 */
export function copyTree(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}
