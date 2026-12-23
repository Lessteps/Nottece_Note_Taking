import { contextBridge, ipcRenderer } from "electron";

// The ONLY thing exposed to the renderer. Mirrors window.pywebview.api's shape.
// The page of a community module gets only its own door; the main process checks who is asking and what it may do.
// It is told by an argument of its process, not by its address, which the page could change.
if (process.argv.includes("--nv-community")) {
  // WebRTC looks up the name of any server in DNS, past the proxy and the page policy, and a name can carry text out.
  // This runs in every frame (nodeIntegrationInSubFrames) before the page can use it, and its constructor is only there.
  contextBridge.executeInMainWorld({
    func: () => {
      for (const name of Object.getOwnPropertyNames(globalThis)) if (/^(?:webkit)?RTC/.test(name)) delete (globalThis as Record<string, unknown>)[name];
    },
  });
  let last: Promise<unknown> = Promise.resolve();
  if (process.isMainFrame) contextBridge.exposeInMainWorld("notevault", {
    // As text and one at a time: a module can slow itself down, but not the app.
    request: async (method: string, ...args: unknown[]) => {
      const text = JSON.stringify([method, ...args]);
      const sent = last.then(() => ipcRenderer.invoke("nv-community", text));
      last = sent.catch(() => undefined);
      const answer = await sent as { value?: unknown; error?: string };
      if (answer.error !== undefined) throw new Error(answer.error);
      return answer.value;
    },
  });
} else contextBridge.exposeInMainWorld("nv", {
  invoke: (method: string, args: unknown[]) => ipcRenderer.invoke("nv", method, args),
  onModuleAvailability: (cb: (id: string, active: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, id: string, active: boolean) => cb(id, active);
    ipcRenderer.on("nv-module-availability", handler);
    return () => ipcRenderer.removeListener("nv-module-availability", handler);
  },
  /** How far a module download is, in percent; null when it ends (channel: nv-module-progress). */
  onModuleProgress: (cb: (id: string, percent: number | null) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, id: string, percent: number | null) => cb(id, percent);
    ipcRenderer.on("nv-module-progress", handler);
    return () => ipcRenderer.removeListener("nv-module-progress", handler);
  },
  /** There is a new version of the app (channel: nv-app-update). */
  onAppUpdate: (cb: (state: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: any) => cb(state);
    ipcRenderer.on("nv-app-update", handler);
    return () => ipcRenderer.removeListener("nv-app-update", handler);
  },
  setInteractiveRouteActive: (active: boolean) => ipcRenderer.send("nv-interactive-route-active", active),
  onInteractiveRouteZoom: (cb: (action: "in" | "out") => void) => {
    const handler = (_event: Electron.IpcRendererEvent, action: "in" | "out") => cb(action);
    ipcRenderer.on("nv-interactive-route-zoom", handler);
    return () => ipcRenderer.removeListener("nv-interactive-route-zoom", handler);
  },
  onWatchEvent: (cb: (data: { eventType: string; relPath: string; fullPath: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: any) => cb(data);
    ipcRenderer.on("vault-watch-event", handler);
    return () => {
      ipcRenderer.removeListener("vault-watch-event", handler);
    };
  },
  onVaultContentChanged: (cb: (plansOnly: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, plansOnly = false) => cb(plansOnly);
    ipcRenderer.on("vault-content-changed", handler);
    return () => {
      ipcRenderer.removeListener("vault-content-changed", handler);
    };
  },
  onBrowserState: (cb: (data: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: any) => cb(data);
    ipcRenderer.on("nv-browser-state", handler);
    return () => {
      ipcRenderer.removeListener("nv-browser-state", handler);
    };
  },
  /** A review notification was clicked: open the Repaso calendar (channel: nv-open-review). */
  onOpenReview: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on("nv-open-review", handler);
    return () => {
      ipcRenderer.removeListener("nv-open-review", handler);
    };
  },
  /** A notification asked to open a module (channel: nv-open-module). */
  onOpenModule: (cb: (module: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, module: string) => cb(module);
    ipcRenderer.on("nv-open-module", handler);
    return () => {
      ipcRenderer.removeListener("nv-open-module", handler);
    };
  },
  /** The capture shortcut was pressed (channel: nv-capture-request). */
  onCaptureRequest: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on("nv-capture-request", handler);
    return () => {
      ipcRenderer.removeListener("nv-capture-request", handler);
    };
  },
  /** A screenshot was saved (channel: nv-capture-done). */
  onCaptureDone: (cb: (data: { rel: string; name: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: any) => cb(data);
    ipcRenderer.on("nv-capture-done", handler);
    return () => {
      ipcRenderer.removeListener("nv-capture-done", handler);
    };
  },
  onWindowState: (cb: (data: { maximized: boolean }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { maximized: boolean }) => cb(data);
    ipcRenderer.on("nv-window-state", handler);
    return () => {
      ipcRenderer.removeListener("nv-window-state", handler);
    };
  },
  /** Tokens of a streamed AI answer (channel: nv-ai-stream). */
  onAiStream: (
    cb: (data: {
      id: string;
      type: "start" | "delta" | "thinking" | "done" | "error";
      text?: string;
      message?: string;
      stopped?: boolean;
    }) => void,
  ) => {
    const handler = (_event: Electron.IpcRendererEvent, data: any) => cb(data);
    ipcRenderer.on("nv-ai-stream", handler);
    return () => {
      ipcRenderer.removeListener("nv-ai-stream", handler);
    };
  },
});
