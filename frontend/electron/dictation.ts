// The voice dictation add-on. In the store it behaves like the other modules, but it brings no screens: it is an engine
// and one or more voice models that are downloaded apart (see src/api/dictationStore.ts), so every build of the app can install it.

import { BrowserWindow, utilityProcess, type UtilityProcess } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_DATA_DIR, AppConfig } from "../src/api/appConfig";
import { dictationEngine, DictationFiles, voiceModel } from "../src/api/dictationStore";
import { setRuntimeDictation } from "../src/api/registry";
import { DICTATION_RATE } from "../src/core/dictationAudio";
import { ApiError } from "../src/core/errors";
import { isDictationVoiceId, type DictationVoiceId, type DictationVoices } from "../src/lib/dictationVoices";

/** Loading the model takes a few seconds: it is kept for a while in case the person dictates again. Longer than a recording can last. */
const IDLE_MS = 3 * 60_000;
/** The slowest computers take less than this for the longest recording. */
const ANSWER_MS = 5 * 60_000;
/** The chat stops recording at two minutes. */
const MAX_SAMPLES = 125 * DICTATION_RATE;

const engine = dictationEngine();
const files = new DictationFiles(path.join(APP_DATA_DIR, "dictation"), engine ?? [], undefined, {
  get: () => AppConfig.get_dictation_voice(), set: (id) => AppConfig.set_dictation_voice(id),
});

type Waiting = { resolve: (text: string) => void; reject: (error: Error) => void };
interface Running { child: UtilityProcess; waiting: Map<number, Waiting>; ended: Promise<void>; idle?: ReturnType<typeof setTimeout> }
let running: Promise<Running> | null = null;
let current: Running | null = null;
let lastId = 0;

async function launch(): Promise<Running> {
  await files.engine.checkEngine();
  const voice = files.current();
  const child = utilityProcess.fork(path.join(path.dirname(fileURLToPath(import.meta.url)), "dictationWorker.js"), [files.engine.dir, JSON.stringify(voiceModel(voice, files.voiceDir(voice)))], {
    serviceName: "NoteVault Dictado", stdio: "ignore",
  });
  const waiting: Running["waiting"] = new Map();
  child.on("message", ({ id, text, error }: { id: number; text?: string; error?: string }) => {
    const asked = waiting.get(id);
    waiting.delete(id);
    if (error !== undefined) console.warn("dictation:", error);
    if (text === undefined) asked?.reject(new ApiError("No se pudo pasar tu voz a texto. Inténtalo otra vez."));
    else asked?.resolve(text);
  });
  const ended = new Promise<void>((done) => child.once("exit", (code) => {
    if (current === run) forget();
    if (waiting.size) console.warn("dictation process ended:", code);
    for (const asked of waiting.values()) asked.reject(new ApiError("El dictado se cerró antes de terminar. Puede faltar memoria: cierra otros programas e inténtalo otra vez."));
    waiting.clear();
    done();
  }));
  const run: Running = { child, waiting, ended };
  // Before it has started it cannot be killed: whoever asks to stop it waits for this.
  const started = await Promise.race([new Promise<boolean>((yes) => child.once("spawn", () => yes(true))), ended.then(() => false)]);
  if (!started) throw new ApiError("No se pudo abrir el motor del dictado. Inténtalo otra vez.");
  return current = run;
}

/** The next request starts another process, even if this one has not ended yet. */
function forget() {
  running = null;
  current = null;
}

function end(run: Running) {
  clearTimeout(run.idle);
  if (current === run) forget();
  run.child.kill();
}

function start(): Promise<Running> {
  if (files.state() !== "active" || changing === "uninstall") throw new ApiError("El dictado por voz no está instalado. Puedes agregarlo desde la Tienda.");
  running ??= launch().catch((error: unknown) => {
    running = null;
    throw error;
  });
  return running;
}

function restWhenIdle(run: Running) {
  clearTimeout(run.idle);
  run.idle = setTimeout(() => { if (!run.waiting.size) end(run); }, IDLE_MS);
}

/** Loads the engine while the person is still speaking. */
export async function prepareDictation(): Promise<{ ok: boolean }> {
  restWhenIdle(await start());
  return { ok: true };
}

export async function transcribe(samples: unknown): Promise<string> {
  if (!(samples instanceof Float32Array) || samples.length > MAX_SAMPLES) throw new ApiError("Grabación inválida.");
  const run = await start();
  const id = ++lastId;
  const limit = setTimeout(() => end(run), ANSWER_MS);
  try {
    return await new Promise<string>((resolve, reject) => {
      run.waiting.set(id, { resolve, reject });
      run.child.postMessage({ id, samples });
    });
  } finally {
    clearTimeout(limit);
    restWhenIdle(run);
  }
}

export async function stopDictation(): Promise<void> {
  const run = await running?.catch(() => null);
  if (!run) return;
  end(run);
  await run.ended;
}

let changing: "download" | "uninstall" | null = null;
let progress: number | null = null;
let paused = false;
let downloadingVoice: DictationVoiceId | null = null;
let downloading: Promise<Status> | null = null;
let cancelDownload = new AbortController();

function broadcast(channel: string, value: boolean | number | null) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, "dictado", value);
  }
}

const status = () => ({ status: files.state(), byteLength: files.byteLength(), progress });
type Status = ReturnType<typeof status>;

function setAvailable(available: boolean) {
  setRuntimeDictation(available);
  broadcast("nv-module-availability", available);
}

async function install(voice: DictationVoiceId): Promise<Status> {
  if (!engine) throw new ApiError("El dictado por voz aún no está disponible para este sistema.");
  if (changing) throw new ApiError("Ya hay una operación en curso.");
  const bytes = files.pendingBytes(voice);
  changing = "download";
  downloadingVoice = voice;
  const report = (percent: number | null) => broadcast("nv-module-progress", progress = percent);
  report(0);
  try {
    if (files.state() !== "active") await stopDictation(); // what is running may be what is replaced
    const { bavail, bsize } = await fs.promises.statfs(APP_DATA_DIR);
    if (bavail * bsize < bytes * 1.1) {
      throw new ApiError(`No hay espacio suficiente: el dictado necesita ${Math.ceil((bytes * 1.1) / 1e6)} MB libres en el disco.`);
    }
    await files.install(voice, {
      cancel: cancelDownload.signal,
      onProgress: (done) => {
        const percent = Math.floor((done / bytes) * 100);
        if (percent !== progress) report(percent);
      },
    });
    await stopDictation(); // the next recording is heard by this one
    setAvailable(true);
    return { ...status(), progress: null };
  } finally {
    changing = null;
    downloadingVoice = null;
    report(null);
  }
}

function update(voice = files.current()): Promise<Status> {
  if (!downloading) {
    cancelDownload = new AbortController();
    downloading = install(voice).finally(() => { downloading = null; });
  }
  return downloading;
}

async function stopDownload() {
  cancelDownload.abort();
  await downloading?.catch(() => undefined);
}

const known = (id: unknown): DictationVoiceId => {
  if (!isDictationVoiceId(id)) throw new ApiError("Modelo de voz desconocido.");
  return id;
};
const notWhileChanging = () => {
  if (changing) throw new ApiError("Ya hay una operación en curso.");
};

export const dictationVoices = (): DictationVoices => ({ voices: files.voices(), downloading: downloadingVoice });

/** Downloads a voice and starts using it. If the add-on is not installed, this installs it. */
export async function downloadDictationVoice(id: unknown): Promise<DictationVoices> {
  const voice = known(id);
  notWhileChanging();
  paused = false;
  await update(voice);
  return dictationVoices();
}

export async function useDictationVoice(id: unknown): Promise<DictationVoices> {
  const voice = known(id);
  notWhileChanging();
  files.use(voice);
  await stopDictation();
  setAvailable(files.state() === "active");
  return dictationVoices();
}

export async function removeDictationVoice(id: unknown): Promise<DictationVoices> {
  const voice = known(id);
  notWhileChanging();
  changing = "uninstall";
  try {
    await stopDictation();
    await files.remove(voice);
  } finally {
    changing = null;
  }
  setAvailable(files.state() === "active");
  return dictationVoices();
}

/** The same shape as the other modules (see moduleDelivery.ts). */
export const dictationDelivery = {
  async init() {
    await files.clean();
    setRuntimeDictation(engine !== null && files.state() === "active");
  },
  status,
  async change(action: "download" | "import" | "uninstall", _win: BrowserWindow | null): Promise<Status> {
    if (action === "import") throw new ApiError("El dictado por voz se instala descargándolo desde la Tienda.");
    if (action === "download") return update();
    if (downloading) await stopDownload();
    if (changing) throw new ApiError("Ya hay una operación en curso.");
    changing = "uninstall";
    try {
      setAvailable(false);
      await stopDictation();
      await files.removeAll();
      return status();
    } finally {
      changing = null;
    }
  },
  /** It keeps nothing in the vault, so nothing can change under it. */
  async whileOff(action: () => void) { action(); },
  download() {
    paused = false;
    return update();
  },
  async cancel() {
    paused = true;
    await stopDownload();
    return status();
  },
  isOutdated: () => files.state() === "outdated",
  isPaused: () => paused,
  update: () => update(),
};
