// The files of the voice dictation add-on: the engine and the voice model. They are downloaded from their publishers,
// because they are too big for a module package, and every one is pinned by hash: nothing else is ever installed.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { gunzipSync } from "node:zlib";
import { ApiError } from "../core/errors.js";
import { DICTATION_VOICES, type DictationVoiceId, type DictationVoiceStatus } from "../lib/dictationVoices.js";
import { DOWNLOAD_CANCELLED } from "../lib/moduleCatalog.js";

interface PinnedFile { name: string; size: number; sha256: string }
/** A file to download. With `files`, it is an npm package and only those files inside it are kept. */
export interface DictationPart extends PinnedFile { url: string; files?: readonly PinnedFile[] }

/** Each changes whenever any of its files below does. */
const ENGINE_VERSION = "sherpa-2.0.4";
const VOICE_VERSION = "1";

const npm = (name: string) => `https://registry.npmjs.org/${name}/-/${name}-2.0.4.tgz`;
const ENGINES: Record<string, DictationPart> = {
  "linux-x64": {
    url: npm("sherpa-onnx-linux-x64"), name: "engine.tgz", size: 11_957_555, sha256: "12ea991d3532b9f0780071e52d706ff744b3badacd54600652ea667e9a98c7ab",
    files: [
      { name: "sherpa-onnx.node", size: 1_024_344, sha256: "bd5612398515636779d83c6c3a79ea3f81bb0b461b11afdb1884a9b36bdd468b" },
      { name: "libsherpa-onnx-c-api.so", size: 8_143_624, sha256: "a90f21e18a473b0d026f8ad4ec8b01f1c4b4e78bb7f6e72aecc34b23f80de448" },
      { name: "libonnxruntime.so", size: 27_026_609, sha256: "4b3607aebd1784b26b6f9b20e4bd974c7ab8287043e4d095cb7d2cb40b5e566e" },
    ],
  },
  "win32-x64": {
    url: npm("sherpa-onnx-win-x64"), name: "engine.tgz", size: 9_321_134, sha256: "c06fd841b2b3c62b2c4f31b47a5262c4924d30872c2f4b6ba415f8cc40e44cee",
    files: [
      { name: "sherpa-onnx.node", size: 760_320, sha256: "8501a425761496a0938d9cb53ee4f012dc69b1dfc4ea26c8fabac1dbf5d785fd" },
      { name: "sherpa-onnx-c-api.dll", size: 5_864_960, sha256: "a04ecaa783110bb823e712e0b15f9c38382d793e40410ba9350929b6716c07ec" },
      { name: "onnxruntime.dll", size: 17_799_168, sha256: "7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25" },
      { name: "onnxruntime_providers_shared.dll", size: 104_960, sha256: "551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d" },
    ],
  },
};

const huggingFace = (repo: string, commit: string, files: readonly PinnedFile[]): readonly DictationPart[] =>
  files.map((file) => ({ ...file, url: `https://huggingface.co/csukuangfj/${repo}/resolve/${commit}/${file.name}` }));

interface VoiceSource {
  parts: readonly DictationPart[];
  /** How the engine is told about the files. */
  model: (file: (name: string) => string) => object;
}

const VOICES: Record<DictationVoiceId, VoiceSource> = {
  // NVIDIA Parakeet TDT 0.6b v3 (CC BY 4.0): Spanish, English and 23 more, and it tells them apart by itself.
  "parakeet-v3": {
    parts: huggingFace("sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8", "1b9656b62082e659d631466eedad15e7fa75b2e0", [
      { name: "encoder.int8.onnx", size: 653_312_901, sha256: "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f" },
      { name: "decoder.int8.onnx", size: 11_845_274, sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5" },
      { name: "joiner.int8.onnx", size: 6_355_277, sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98" },
      { name: "tokens.txt", size: 93_939, sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
    ]),
    model: (file) => ({
      transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), joiner: file("joiner.int8.onnx") },
      modelType: "nemo_transducer", tokens: file("tokens.txt"),
    }),
  },
  // NVIDIA STT Es FastConformer Hybrid Large P&C (CC BY 4.0).
  "fastconformer-es": {
    parts: huggingFace("sherpa-onnx-nemo-fast-conformer-ctc-es-1424-int8", "05a9908f7571fd39c774445806dfb8189bcdb43d", [
      { name: "model.int8.onnx", size: 131_652_445, sha256: "9539b206ba7cb46231e24eb1f1d7269370bfd45209c549d70e2bfd0e9f3b021a" },
      { name: "tokens.txt", size: 10_871, sha256: "6191b4853e3654f053c42f6fd184ca53b402987aefdd6ff6baa68034d803ee85" },
    ]),
    model: (file) => ({ nemoCtc: { model: file("model.int8.onnx") }, tokens: file("tokens.txt") }),
  },
  // Useful Sensors Moonshine Base (MIT).
  "moonshine-en": {
    parts: huggingFace("sherpa-onnx-moonshine-base-en-int8", "052b0798ad1bf046a140fdd4efcd9426530fa3f5", [
      { name: "preprocess.onnx", size: 14_077_290, sha256: "ffa630d395c5ccf76f5d4954be5b882df76aaf6491519ec01fd82ea7a3819fb2" },
      { name: "encode.int8.onnx", size: 50_311_494, sha256: "7e38770f776f2e5583a53b052936005df2ba5c833d7e09c2a5fd796b94bf73e2" },
      { name: "uncached_decode.int8.onnx", size: 122_120_451, sha256: "c01f4b35093bcac20d352d23a75a539e772964579f9d024a90e5e6f09cae9987" },
      { name: "cached_decode.int8.onnx", size: 99_983_837, sha256: "2db74e51cedf64a8b1be3c8192e0bb5e4923af0e90bd9e87f8e8771873f8ea03" },
      { name: "tokens.txt", size: 436_688, sha256: "1165c2aeb9f72f457a83be2d459a09054f27490acd9b41bd43794dfd25e296ea" },
    ]),
    model: (file) => ({
      moonshine: {
        preprocessor: file("preprocess.onnx"), encoder: file("encode.int8.onnx"),
        uncachedDecoder: file("uncached_decode.int8.onnx"), cachedDecoder: file("cached_decode.int8.onnx"),
      },
      tokens: file("tokens.txt"),
    }),
  },
};

/** The engine for this computer, or null when there is none. */
export function dictationEngine(platform: string = process.platform, arch: string = process.arch): readonly DictationPart[] | null {
  const engine = ENGINES[`${platform}-${arch}`];
  return engine ? [engine] : null;
}

export const dictationVoiceParts = (id: DictationVoiceId): readonly DictationPart[] => VOICES[id].parts;

export const voiceModel = (id: DictationVoiceId, dir: string): object => VOICES[id].model((name) => path.join(dir, name));

/** A download that says nothing for this long is over. */
const STALL_MS = 60_000;
const FAILED = "No se pudo descargar el dictado. Revisa tu conexión e inténtalo otra vez: sigue desde donde quedó.";
const WRONG = "Un archivo del dictado no coincide con el oficial. Inténtalo otra vez.";

const sizeOf = (file: string): number => {
  try { return fs.statSync(file).size; } catch { return -1; }
};

async function hashOf(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash;
}

/** The files with these names inside an npm package (a gzipped tar, all under one folder). */
function unpack(archive: Buffer, names: readonly PinnedFile[]): Map<string, Buffer> {
  const tar = gunzipSync(archive, { maxOutputLength: 256 * 1024 * 1024 });
  const found = new Map<string, Buffer>();
  const text = (from: number, length: number) => tar.toString("latin1", from, from + length).split("\0")[0]!.trim();
  for (let at = 0; at + 512 <= tar.length && tar[at];) {
    const size = parseInt(text(at + 124, 12), 8);
    if (!Number.isSafeInteger(size) || size < 0) break;
    const name = path.posix.basename(text(at, 100));
    if (names.some((f) => f.name === name)) found.set(name, tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return found;
}

interface InstallOptions { cancel?: AbortSignal; onProgress?: (bytes: number) => void }

/** One thing that is downloaded whole, the engine or a voice, in a folder of its own. */
export class DictationStore {
  readonly dir: string;
  /** Of the whole download. */
  readonly byteLength: number;
  private readonly staging: string;
  private readonly installed: readonly PinnedFile[];

  constructor(private readonly root: string, version: string, private readonly parts: readonly DictationPart[], private readonly stall = STALL_MS) {
    this.dir = path.join(root, version);
    this.staging = `${this.dir}.part`;
    this.byteLength = parts.reduce((n, part) => n + part.size, 0);
    this.installed = parts.flatMap((part) => part.files ?? [part]);
  }

  /** By size, which is quick: the hashes were checked when installing, and those of the engine again before running it. */
  state(): "missing" | "active" | "damaged" | "outdated" {
    if (fs.existsSync(this.dir)) return this.installed.every((f) => sizeOf(path.join(this.dir, f.name)) === f.size) ? "active" : "damaged";
    return this.others().some((name) => !name.endsWith(".part")) ? "outdated" : "missing";
  }

  private others(): string[] {
    try { return fs.readdirSync(this.root).filter((name) => name !== path.basename(this.dir)); } catch { return []; }
  }

  /** Removes a download that was left halfway. */
  clean(): void {
    for (const name of this.others()) if (name.endsWith(".part")) fs.rmSync(path.join(this.root, name), { recursive: true, force: true });
  }

  /** The files that run as code are the official ones. */
  async checkEngine(): Promise<void> {
    for (const file of this.parts.flatMap((part) => part.files ?? [])) {
      const hash = await hashOf(path.join(this.dir, file.name)).catch(() => null);
      if (hash?.digest("hex") !== file.sha256) throw new ApiError("El motor del dictado no coincide con el oficial. Desinstálalo y vuelve a instalarlo desde la Tienda.");
    }
  }

  /** What was already downloaded is kept if the connection drops, so trying again goes on from there. */
  async install({ cancel, onProgress }: InstallOptions = {}): Promise<void> {
    try {
      fs.mkdirSync(this.staging, { recursive: true, mode: 0o700 });
      let done = 0;
      for (const part of this.parts) {
        if (!part.files || !this.unpacked(part.files)) await this.fetchPart(part, cancel, (bytes) => onProgress?.(done + bytes));
        done += part.size;
        onProgress?.(done);
      }
      cancel?.throwIfAborted();
      fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
      fs.renameSync(this.staging, this.dir);
      for (const name of this.others()) fs.rmSync(path.join(this.root, name), { recursive: true, force: true, maxRetries: 5 });
    } catch (error) {
      if (cancel?.aborted) {
        fs.rmSync(this.staging, { recursive: true, force: true, maxRetries: 5 });
        throw new ApiError(DOWNLOAD_CANCELLED);
      }
      if (error instanceof ApiError) throw error;
      if ((error as NodeJS.ErrnoException).code === "ENOSPC") throw new ApiError("No queda espacio en el disco para el dictado.");
      console.warn("dictation download:", error instanceof Error ? error.message : String(error));
      throw new ApiError(FAILED);
    }
  }

  private unpacked(files: readonly PinnedFile[]): boolean {
    return files.every((f) => sizeOf(path.join(this.staging, f.name)) === f.size);
  }

  private async fetchPart(part: DictationPart, cancel: AbortSignal | undefined, onBytes: (bytes: number) => void): Promise<void> {
    const file = path.join(this.staging, part.name);
    let have = Math.max(0, sizeOf(file));
    let hash = have ? await hashOf(file) : createHash("sha256");
    if (have < part.size) {
      const stalled = new AbortController();
      let timer = setTimeout(() => stalled.abort(), this.stall);
      let handle: fs.promises.FileHandle | undefined;
      try {
        const res = await fetch(part.url, {
          headers: have ? { Range: `bytes=${have}-` } : {},
          signal: cancel ? AbortSignal.any([stalled.signal, cancel]) : stalled.signal,
        });
        if (!res.ok || !res.body) {
          await res.body?.cancel().catch(() => undefined);
          throw new Error(`${part.name}: HTTP ${res.status}`);
        }
        if (have && res.status !== 206) { // it sends the whole file again
          have = 0;
          hash = createHash("sha256");
        }
        // Emptied by opening it: Windows does not let a file opened to append be truncated.
        handle = await fs.promises.open(file, have ? "a" : "w");
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          clearTimeout(timer);
          timer = setTimeout(() => stalled.abort(), this.stall);
          have += chunk.length;
          if (have > part.size) break;
          hash.update(chunk);
          await handle.appendFile(chunk); // all of it: `write` may stop halfway on a full disk
          onBytes(have);
        }
        await handle.sync();
      } finally {
        clearTimeout(timer);
        await handle?.close();
      }
      if (have < part.size) throw new Error(`${part.name}: ${have} of ${part.size} bytes`);
    }
    if (have !== part.size || hash.digest("hex") !== part.sha256) {
      fs.rmSync(file, { force: true });
      throw new ApiError(WRONG);
    }
    if (!part.files) return;
    const inside = unpack(fs.readFileSync(file), part.files);
    for (const { name, size, sha256 } of part.files) {
      const bytes = inside.get(name);
      if (bytes?.length !== size || createHash("sha256").update(bytes).digest("hex") !== sha256) throw new ApiError(WRONG);
      fs.writeFileSync(path.join(this.staging, name), bytes);
    }
    fs.rmSync(file);
  }

  async remove(): Promise<void> {
    // On Windows a file of a process that just ended may still be busy for a moment.
    await fs.promises.rm(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

type VoiceParts = Record<DictationVoiceId, readonly DictationPart[]>;
const ALL_VOICES = Object.fromEntries(DICTATION_VOICES.map(({ id }) => [id, VOICES[id].parts])) as VoiceParts;

/** The engine and the voices of this computer. One voice listens at a time; `saved` remembers which. */
export class DictationFiles {
  readonly engine: DictationStore;
  private readonly stores: Record<DictationVoiceId, DictationStore>;

  constructor(
    private readonly root: string, engine: readonly DictationPart[], voices: VoiceParts = ALL_VOICES,
    private readonly saved: { get(): string; set(id: DictationVoiceId): void },
  ) {
    this.engine = new DictationStore(path.join(root, "engine"), ENGINE_VERSION, engine);
    this.stores = Object.fromEntries(DICTATION_VOICES.map(({ id }) =>
      [id, new DictationStore(path.join(root, id), VOICE_VERSION, voices[id])])) as Record<DictationVoiceId, DictationStore>;
  }

  private present(): DictationVoiceId[] {
    return DICTATION_VOICES.map((v) => v.id).filter((id) => this.stores[id].state() !== "missing");
  }

  /** The voice that listens, or the one to begin with. */
  current(): DictationVoiceId {
    const present = this.present();
    const saved = this.saved.get();
    return present.find((id) => id === saved) ?? present[0] ?? DICTATION_VOICES[0].id;
  }

  voiceDir(id: DictationVoiceId): string {
    return this.stores[id].dir;
  }

  voices(): DictationVoiceStatus[] {
    const inUse = this.present().length ? this.current() : null;
    return DICTATION_VOICES.map(({ id }) => ({ id, status: this.stores[id].state(), byteLength: this.stores[id].byteLength, inUse: id === inUse }));
  }

  /** Whether the person can dictate. */
  state(): ReturnType<DictationStore["state"]> {
    if (!this.present().length) return "missing";
    const states = [this.engine.state(), this.stores[this.current()].state()];
    if (states.every((s) => s === "active")) return "active";
    return states.every((s) => s === "active" || s === "outdated") ? "outdated" : "damaged";
  }

  /** What there is, or what installing it would download. */
  byteLength(): number {
    const present = this.present();
    const stores = present.length ? [this.engine, ...present.map((id) => this.stores[id])] : [this.engine, this.stores[this.current()]];
    return stores.reduce((n, store) => n + store.byteLength, 0);
  }

  /** What is still to be downloaded to use a voice. */
  private pending(id: DictationVoiceId): DictationStore[] {
    return [this.engine, this.stores[id]].filter((store) => store.state() !== "active");
  }

  pendingBytes(id: DictationVoiceId): number {
    return this.pending(id).reduce((n, store) => n + store.byteLength, 0);
  }

  /** Downloads a voice, and the engine if it is not there, and starts using it. */
  async install(id: DictationVoiceId, { cancel, onProgress }: InstallOptions = {}): Promise<void> {
    let done = 0;
    try {
      for (const store of this.pending(id)) {
        await store.install({ cancel, onProgress: (bytes) => onProgress?.(done + bytes) });
        done += store.byteLength;
      }
    } catch (error) {
      if (cancel?.aborted) await this.clean();
      throw error;
    }
    this.saved.set(id);
  }

  use(id: DictationVoiceId): void {
    if (this.stores[id].state() !== "active") throw new ApiError("Ese modelo de voz no está descargado.");
    this.saved.set(id);
  }

  async remove(id: DictationVoiceId): Promise<void> {
    await this.stores[id].remove();
    await this.clean();
  }

  /** Removes the downloads that were left halfway, and the engine if no voice needs it. */
  async clean(): Promise<void> {
    for (const store of [this.engine, ...Object.values(this.stores)]) store.clean();
    if (!this.present().length) await this.removeAll();
  }

  async removeAll(): Promise<void> {
    // On Windows a file of a process that just ended may still be busy for a moment.
    await fs.promises.rm(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
