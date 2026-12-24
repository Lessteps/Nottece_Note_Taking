// The process that turns speech into text. It runs apart from the app: the engine is native code that takes seconds of
// full CPU and over 1 GB of memory, and when this process ends all of that is given back.

import { createRequire } from "node:module";
import path from "node:path";
import { cutAtSilence, DICTATION_RATE } from "../src/core/dictationAudio";

interface Engine {
  createOfflineRecognizer(config: object): object;
  createOfflineStream(recognizer: object): object;
  acceptWaveformOffline(stream: object, audio: { samples: Float32Array; sampleRate: number }): void;
  decodeOfflineStream(recognizer: object, stream: object): void;
  getOfflineStreamResultAsJson(stream: object): string;
}

const dir = process.argv.at(-1)!;
const engine = createRequire(import.meta.url)(path.join(dir, "sherpa-onnx.node")) as Engine;
const file = (name: string) => path.join(dir, name);
const recognizer = engine.createOfflineRecognizer({
  featConfig: { sampleRate: DICTATION_RATE, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), joiner: file("joiner.int8.onnx") },
    modelType: "nemo_transducer", tokens: file("tokens.txt"), numThreads: 2, provider: "cpu", debug: 0,
  },
});

function transcribe(samples: Float32Array): string {
  return cutAtSilence(samples).map((piece) => {
    const stream = engine.createOfflineStream(recognizer);
    engine.acceptWaveformOffline(stream, { samples: piece, sampleRate: DICTATION_RATE });
    engine.decodeOfflineStream(recognizer, stream);
    return (JSON.parse(engine.getOfflineStreamResultAsJson(stream)) as { text: string }).text.trim();
  }).filter(Boolean).join(" ");
}

process.parentPort.on("message", ({ data }: { data: { id: number; samples: Float32Array } }) => {
  try {
    process.parentPort.postMessage({ id: data.id, text: transcribe(data.samples) });
  } catch (error) {
    process.parentPort.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
});
