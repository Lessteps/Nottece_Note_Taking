import { LoaderCircle, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "../../lib/bridge";
import { moduleMessage } from "../../lib/moduleMessage";
import { recordVoice, type VoiceRecording } from "../../lib/voiceRecording";
import { isModuleAvailable, useApp } from "../../store/app";
import { cn } from "../ui";

const MAX_SECONDS = 120;

interface Props {
  /** The box of the chat: what is said is written in it, and never sent. */
  box: RefObject<HTMLTextAreaElement | null>;
  setText: (change: (text: string) => string) => void;
  /** The most characters the box takes. */
  limit?: number;
}

/** Speaks instead of typing. It is only there with the voice dictation add-on installed. */
export function VoiceButton(props: Props) {
  const installed = useApp((s) => isModuleAvailable("dictado", s.info));
  return installed ? <Dictation {...props} /> : null;
}

function Dictation({ box, setText, limit = Infinity }: Props) {
  const [state, setState] = useState<"idle" | "starting" | "recording" | "writing">("idle");
  const [seconds, setSeconds] = useState(0);
  const recording = useRef<VoiceRecording | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recording.current?.cancel();
    };
  }, []);
  const toast = useApp((s) => s.toast);

  const start = async () => {
    setState("starting");
    try {
      const started = await recordVoice();
      if (!mounted.current) return started.cancel();
      recording.current = started;
      setSeconds(0);
      setState("recording");
      // If the engine fails to load, the answer to the recording says it.
      void api.dictationPrepare().catch(() => undefined);
    } catch {
      setState("idle");
      toast("error", "No se pudo usar el micrófono. Revisa que esté conectado y que tu sistema permita usarlo.");
    }
  };

  const finish = async () => {
    const ended = recording.current;
    if (!ended) return;
    recording.current = null;
    setState("writing");
    try {
      const said = await api.dictationTranscribe(await ended.stop());
      if (!mounted.current) return;
      if (!said) return toast("info", "No se oyó nada. Acércate al micrófono e inténtalo otra vez.");
      setText((text) => (text.trim() ? `${text.trimEnd()} ${said}` : said).slice(0, limit));
      // Ready to correct or send, unless the person went to write somewhere else meanwhile.
      if (document.activeElement === document.body || document.activeElement === button.current) box.current?.focus();
    } catch (error) {
      if (mounted.current) toast("error", moduleMessage(error));
    } finally {
      setState("idle");
    }
  };

  useEffect(() => {
    if (state !== "recording") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);
  // Also when its chat goes out of sight (another module on screen): the microphone must not stay on unseen.
  const over = state === "recording" && (seconds >= MAX_SECONDS || (seconds > 0 && button.current?.checkVisibility?.() === false));
  useEffect(() => {
    if (over) void finish();
  }); // `finish` does nothing the second time

  const label = state === "recording" ? "Terminar de dictar" : state === "writing" ? "Escribiendo lo que dijiste…" : state === "starting" ? "Encendiendo el micrófono…" : "Dictar por voz";
  return (
    <button ref={button} type="button" title={label} aria-label={label} disabled={state === "writing" || state === "starting"} onClick={() => void (state === "recording" ? finish() : start())}
      className={cn(
        "flex h-7 min-w-7 flex-none items-center justify-center gap-1 rounded-full px-1.5 hover:bg-hover hover:text-text",
        state === "recording" ? "bg-danger/15 text-danger" : "text-dim",
      )}>
      {state === "recording" ? <><Square size={11} fill="currentColor" /><span className="font-mono text-[11px]">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</span></>
        : state !== "idle" ? <LoaderCircle size={15} className="animate-spin" /> : <Mic size={15} />}
    </button>
  );
}
