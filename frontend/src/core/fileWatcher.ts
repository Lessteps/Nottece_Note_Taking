/**
 * File Watcher Service for NoteVault.
 * Ported from notevault_app/core/file_watcher.py.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { watch as chokidarWatch, type FSWatcher as ChokidarWatcher } from "chokidar";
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
  private watcher: fs.FSWatcher | ChokidarWatcher | null = null;
  private lastTriggerTimes = new Map<string, number>();
  isRunning = false;
  private ready: Promise<void> = Promise.resolve();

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

  /**
   * Un cambio ya normalizado (ruta relativa con "/"): aplica el filtro y la deduplicación y avisa.
   * Es el mismo camino para los dos vigilantes, así que se comportan igual de cara al resto de la app.
   */
  private handle(eventType: string, filename: string): void {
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

    this.onModifiedCallback({ eventType, relPath: filename, fullPath: path.join(this.watchDir, filename) });
  }

  /** Se cumple cuando el vigilante ya está armado: lo que se escriba antes puede no avisar (el escaneo inicial es asíncrono). */
  whenReady(): Promise<void> {
    return this.ready;
  }

  start(): void {
    if (this.isRunning || !fs.existsSync(this.watchDir)) {
      return;
    }

    try {
      // En Linux el `fs.watch` recursivo de Node 22 y 24 (el de Electron) no avisa cuando se BORRA un fichero: un borrado externo
      // (Syncthing, otro editor) nunca llegaba a la interfaz. Allí se vigila con chokidar, que observa cada carpeta por separado.
      this.ready = Promise.resolve();
      this.watcher = process.platform === "linux" ? this.watchWithChokidar() : this.watchNative();
      this.isRunning = true;
    } catch {
      this.isRunning = false;
    }
  }

  private watchNative(): fs.FSWatcher {
    const watcher = fs.watch(this.watchDir, { recursive: true }, (eventType, rawFilename) => {
      if (!rawFilename) return;
      this.handle(eventType, String(rawFilename).replace(/\\/g, "/"));
    });
    watcher.on("error", () => this.stop());
    return watcher;
  }

  private watchWithChokidar(): ChokidarWatcher {
    const watcher = chokidarWatch(this.watchDir, {
      ignoreInitial: true,
      ignorePermissionErrors: true,
      // No se entra en las carpetas que el filtro de `handle` descartaría siempre: ahorra watches de inotify en vaults grandes.
      // Las demás carpetas ocultas (`.notevault/mentor/plans`) sí se recorren: sus planes avisan.
      ignored: (target) => {
        const rel = path.relative(this.watchDir, target).replace(/\\/g, "/");
        return rel.split("/").some((p) => p === ".git" || p === "node_modules" || p === "__pycache__" || p === ATTACHMENTS_DIR);
      },
    });
    // Los avisos de chokidar se traducen a los de `fs.watch`: «change» solo para modificar; crear y borrar son «rename».
    watcher.on("all", (event, fullPath) => {
      const rel = path.relative(this.watchDir, fullPath).replace(/\\/g, "/");
      if (!rel || rel.startsWith("..")) return;
      this.handle(event === "change" ? "change" : "rename", rel);
    });
    // Un error del vigilante (p. ej. permisos) no debe tumbar la app ni dejar `whenReady` colgado.
    this.ready = new Promise<void>((resolve) => {
      watcher.once("ready", () => resolve());
      watcher.on("error", () => resolve());
    });
    return watcher;
  }

  stop(): void {
    if (this.watcher) {
      try {
        void Promise.resolve(this.watcher.close()).catch(() => {});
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
