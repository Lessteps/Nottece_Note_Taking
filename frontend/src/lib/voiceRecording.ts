import { DICTATION_RATE } from "../core/dictationAudio";

export interface VoiceRecording {
  /** Ends it and gives what was heard, ready for the dictation engine. */
  stop: () => Promise<Float32Array>;
  /** Ends it and forgets it. */
  cancel: () => void;
}

/** One channel, 16,000 samples per second. */
async function toSamples(audio: Blob): Promise<Float32Array> {
  if (!audio.size) return new Float32Array();
  // An offline context of that rate already converts to it while decoding.
  const decoded = await new OfflineAudioContext(1, 1, DICTATION_RATE).decodeAudioData(await audio.arrayBuffer());
  const samples = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    decoded.getChannelData(c).forEach((value, i) => { samples[i]! += value / decoded.numberOfChannels; });
  }
  return samples;
}

export async function recordVoice(): Promise<VoiceRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const off = () => stream.getTracks().forEach((track) => track.stop());
  try {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const ended = new Promise<void>((done) => { recorder.onstop = () => { off(); done(); }; });
    recorder.start();
    return {
      stop: async () => {
        if (recorder.state !== "inactive") recorder.stop();
        await ended;
        return toSamples(new Blob(chunks, { type: recorder.mimeType }));
      },
      cancel: off, // without tracks the recorder ends by itself
    };
  } catch (error) {
    off();
    throw error;
  }
}
