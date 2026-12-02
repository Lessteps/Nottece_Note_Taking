/**
 * File Watcher Service for NoteVault.
 * Ported from notevault_app/core/file_watcher.py.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { ATTACHMENTS_DIR } from "./attachments";
import { isMentorPlanPath } from "./vaultFormat";

export interface WatchEvent {
  eventType: string;
  relPath: string;
  fullPath: string;
}

export type WatchCallback = (event: WatchEvent) => void;

export class FileWatcherService {
  private watchDir: string;
  private onModifiedCallback: WatchCallback;
  private watcher: fs.FSWatcher | null = null;
  private lastTriggerTimes = new Map<string, number>();
  isRunning = false;

  /**
   * `onModifiedCallback` receives the whole event — one call per change.
   * The event carries `fullPath`, `relPath` and `eventType`.
   */
  constructor(watchDir: string, onModifiedCallback: WatchCallback) {
    this.watchDir = path.resolve(watchDir);
    this.onModifiedCallback = (event: WatchEvent) => {
      if (typeof onModifiedCallback === "function") {
        try {
          (onModifiedCallback as WatchCallback)(event);
        } catch {
          // Ignore callback errors
        }
      }
    };
  }

  start(): void {
    if (this.isRunning || !fs.existsSync(this.watchDir)) {
      return;
    }

    try {
      this.watcher = fs.watch(this.watchDir, { recursive: true }, (eventType, rawFilename) => {
        if (!rawFilename) return;
        const filename = String(rawFilename).replace(/\\/g, "/");
        if (isMentorPlanPath(filename)) {
          // Electron debounces these together; later writes must reset the quiet period.
          this.onModifiedCallback({ eventType, relPath: filename, fullPath: path.join(this.watchDir, filename) });
          return;
        }

        // Ignore other internal data, attachments and dependencies.
        const parts = filename.split("/").filter(Boolean);
        if (parts.some((p) => p.startsWith(".") || p === "node_modules" || p === "__pycache__" || p === ATTACHMENTS_DIR)) {
          return;
        }

        const now = performance.now();
        const prev = this.lastTriggerTimes.get(filename) ?? 0;
        if (now - prev < 200) {
          return;
        }
        this.lastTriggerTimes.set(filename, now);
        if (this.lastTriggerTimes.size > 200) {
          this.lastTriggerTimes.clear();
        }

        const fullPath = path.join(this.watchDir, filename);
        try {
          this.onModifiedCallback({
            eventType: eventType ?? "change",
            relPath: filename,
            fullPath,
          });
        } catch {
          // Ignore callback errors
        }
      });
      this.isRunning = true;
    } catch {
      this.isRunning = false;
    }
  }

  stop(): void {
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        /* ignore close errors */
      }
      this.watcher = null;
    }
    this.isRunning = false;
  }

  refresh(): void {
    try {
      this.onModifiedCallback({
        eventType: "change",
        relPath: "",
        fullPath: this.watchDir,
      });
    } catch {
      // Ignore
    }
  }
}
