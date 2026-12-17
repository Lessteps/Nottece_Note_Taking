/**
 * Adaptive Non-Repeating Skill Gym ("Gimnasio de Habilidades").
 * - Area-specific deliberate practice pedagogy (Python critical thinking vs HTML/CSS UI patterns vs FigCraft vs PGlite SQL vs HTTP Architecture).
 * - Guaranteed 0-repeat Problem Fingerprint Registry + Adaptive Difficulty (D1->D4) + Interleaving + Variation Theory.
 * - Unified 3-Channel Generation & Verification (Local Agent / Web Chat Copy-Paste / Direct API Key).
 * - Auto-Sync to GitHub Portfolio on 100/100 (respecting Mentor Testing Mode).
 */

import { CheckCircle2, Copy, Dumbbell, RefreshCw, Shuffle, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import {
  buildGymGeneratePrompt,
  buildGymVerifyPrompt,
  buildInstantAdaptiveDrill,
  getGymTrack,
  GYM_TRACKS,
  loadGymState,
  parseGymDrillJson,
  parseGymGradeJson,
  pickNextAdaptiveSeed,
  saveGymState,
  type GymChannel,
  type GymDifficulty,
  type GymDrill,
  type GymGradeResult,
  type GymState,
  type GymTrackId,
} from "../../lib/skillGym";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { SpecializedLabHost } from "../labs/SpecializedLabHost";
import { cn } from "../ui";

export function SkillGymView({ space = "Programación" }: { space?: string }) {
  const toast = useApp((s) => s.toast);
  const testingMode = useMentorTesting((s) => s.enabled);

  const [state, setState] = useState<GymState>(() => loadGymState());
  const [trackId, setTrackId] = useState<GymTrackId>("python-logic");
  const [interleaving, setInterleaving] = useState(false);
  const [diffOverride, setDiffOverride] = useState<GymDifficulty | "auto">("auto");
  const [channel, setChannel] = useState<GymChannel>("web");
  const [busy, setBusy] = useState(false);

  const [activeSeed, setActiveSeed] = useState(() => pickNextAdaptiveSeed("python-logic", loadGymState()));
  const [drill, setDrill] = useState<GymDrill>(() => buildInstantAdaptiveDrill(pickNextAdaptiveSeed("python-logic", loadGymState())));
  const [answer, setAnswer] = useState<string>(() => drill.starterCode || "");
  const [webPasteJson, setWebPasteJson] = useState("");
  const [webGradePaste, setWebGradePaste] = useState("");
  const [grade, setGrade] = useState<GymGradeResult | null>(null);

  const track = useMemo(() => getGymTrack(drill.trackId), [drill.trackId]);

  const registerFingerprint = (nextDrill: GymDrill) => {
    const nextState: GymState = {
      ...state,
      fingerprints: [
        ...state.fingerprints,
        {
          key: nextDrill.fingerprintKey,
          trackId: nextDrill.trackId,
          pattern: nextDrill.pattern,
          domain: nextDrill.domain,
          constraint: nextDrill.constraint,
          difficulty: nextDrill.difficulty,
          at: new Date().toISOString(),
        },
      ],
    };
    setState(nextState);
    saveGymState(nextState, testingMode);
  };

  const nextSeedFor = (tId: GymTrackId = trackId) =>
    pickNextAdaptiveSeed(tId, state, {
      interleaving,
      ...(diffOverride !== "auto" ? { difficultyOverride: diffOverride } : {}),
    });

  const handleGenerateInstant = (tId: GymTrackId = trackId) => {
    const seed = nextSeedFor(tId);
    const next = buildInstantAdaptiveDrill(seed);
    setActiveSeed(seed);
    setDrill(next);
    setAnswer(next.starterCode || "");
    setGrade(null);
    registerFingerprint(next);
  };

  const handleCopyGeneratePrompt = async (ch: "agent" | "web") => {
    const seed = nextSeedFor();
    setActiveSeed(seed);
    const prompt = buildGymGeneratePrompt(seed, state.fingerprints, ch);
    const ok = await copyText(prompt);
    toast(
      ok ? "info" : "error",
      ok ? `Prompt de generación (${ch === "agent" ? "Agente" : "Chat Web"}) copiado con 0 repeticiones.` : "No se pudo copiar.",
    );
  };

  const handleImportWebDrill = () => {
    try {
      const imported = parseGymDrillJson(webPasteJson, activeSeed);
      setDrill(imported);
      setAnswer(imported.starterCode || "");
      setGrade(null);
      setWebPasteJson("");
      registerFingerprint(imported);
      toast("info", `Ejercicio «${imported.title}» importado.`);
    } catch (e) {
      toast("error", (e as Error).message || "JSON de ejercicio inválido.");
    }
  };

  const handleGenerateViaApi = async () => {
    setBusy(true);
    try {
      const seed = nextSeedFor();
      setActiveSeed(seed);
      const prompt = buildGymGeneratePrompt(seed, state.fingerprints, "api");
      const res = await api.skillGymGenerate(prompt);
      const imported = parseGymDrillJson(res.raw, seed);
      setDrill(imported);
      setAnswer(imported.starterCode || "");
      setGrade(null);
      registerFingerprint(imported);
      toast("info", `Nuevo ejercicio adaptativo generado: ${imported.title}`);
    } catch (e) {
      toast("error", (e as Error).message || "No se pudo generar con API Key.");
    } finally {
      setBusy(false);
    }
  };

  const applyGradeResult = (res: GymGradeResult) => {
    setGrade(res);
    const nextDiff =
      res.score >= 100
        ? (Math.min(4, drill.difficulty + 1) as GymDifficulty)
        : res.score < 70 && drill.difficulty > 1
          ? ((drill.difficulty - 1) as GymDifficulty)
          : drill.difficulty;
    const nextWeak = { ...state.weakPatternByTrack };
    if (res.score < 100) nextWeak[drill.trackId] = res.weakPattern || drill.pattern;
    else delete nextWeak[drill.trackId];

    const nextState: GymState = {
      ...state,
      difficultyByTrack: { ...state.difficultyByTrack, [drill.trackId]: nextDiff },
      weakPatternByTrack: nextWeak,
      completed: [
        ...state.completed,
        {
          drillId: drill.id,
          fingerprintKey: drill.fingerprintKey,
          trackId: drill.trackId,
          title: drill.title,
          pattern: drill.pattern,
          difficulty: drill.difficulty,
          score: res.score,
          answer,
          feedback: res.feedback,
          completedAt: new Date().toISOString(),
        },
      ],
    };
    setState(nextState);
    saveGymState(nextState, testingMode);

    // Auto-Sync to GitHub Portfolio on 100/100 (only when Testing Mode is OFF and user enabled Auto-Sync)
    if (res.score >= 100 && !testingMode) {
      try {
        if (localStorage.getItem("nv.atomic.autoSyncGithub") === "true") {
          const targetDir = localStorage.getItem("nv.atomic.portfolioRepoDir") || undefined;
          void api.atomicPortfolioSync({ space, push: true, ...(targetDir ? { targetDir } : {}) }).catch(() => {});
        }
      } catch {
        /* ignore */
      }
    }
  };

  const handleCopyVerifyPrompt = async (ch: "agent" | "web") => {
    const prompt = buildGymVerifyPrompt(drill, answer, ch);
    const ok = await copyText(prompt);
    toast(ok ? "info" : "error", ok ? `Prompt de verificación (${ch === "agent" ? "Agente" : "Chat Web"}) copiado.` : "No se pudo copiar.");
  };

  const handleImportWebGrade = () => {
    try {
      const res = parseGymGradeJson(webGradePaste);
      applyGradeResult(res);
      setWebGradePaste("");
      toast(res.score >= 100 ? "info" : "error", `Evaluación importada: ${res.score}/100`);
    } catch (e) {
      toast("error", (e as Error).message || "JSON de evaluación inválido.");
    }
  };

  const handleVerifyViaApi = async () => {
    setBusy(true);
    try {
      const prompt = buildGymVerifyPrompt(drill, answer, "api");
      const res = await api.skillGymGrade(prompt);
      const parsed = parseGymGradeJson(res.raw);
      applyGradeResult(parsed);
      toast(parsed.score >= 100 ? "info" : "error", `Evaluado: ${parsed.score}/100`);
    } catch (e) {
      toast("error", (e as Error).message || "No se pudo verificar con API Key.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-5" data-testid="skill-gym-view">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent-text">
            <Dumbbell size={13} /> Entrenamiento Deliberado · 0 Repeticiones
          </p>
          <h1 className="mt-1 text-2xl font-bold text-text">Gimnasio de Habilidades Adaptativo</h1>
          <p className="mt-1 text-[12.5px] text-dim">{track.cognitiveFocus}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
          <span className="rounded-lg border border-line bg-card px-2.5 py-1 font-mono text-dim">
            Inéditos: <strong className="text-text">{state.fingerprints.length}</strong> · 100/100:{" "}
            <strong className="text-emerald-300">{state.completed.filter((c) => c.score >= 100).length}</strong>
          </span>
          {testingMode && (
            <span className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-300">
              Modo testing (sin guardado)
            </span>
          )}
        </div>
      </header>

      {/* Track Selector + Adaptive Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        {GYM_TRACKS.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`gym-track-${t.id}`}
            onClick={() => {
              setTrackId(t.id);
              handleGenerateInstant(t.id);
            }}
            className={cn(
              "rounded-full border px-3 py-1 text-[12px] font-medium transition",
              trackId === t.id
                ? "border-accent bg-accent text-white"
                : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
            )}
          >
            {t.shortLabel}
          </button>
        ))}
      </div>

      {/* Controls Bar: Interleaving, Difficulty, 3-Channel Selector, Next Drill */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-3 text-[12px]">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-text">
          <input type="checkbox" checked={interleaving} onChange={(e) => setInterleaving(e.target.checked)} />
          <Shuffle size={12} className="text-accent-text" /> Interleaving
        </label>
        <select
          value={diffOverride}
          onChange={(e) => setDiffOverride(e.target.value === "auto" ? "auto" : (Number(e.target.value) as GymDifficulty))}
          className="rounded-lg border border-line bg-card px-2.5 py-1 text-text"
        >
          <option value="auto">Dificultad: Adaptativa (D{drill.difficulty})</option>
          <option value="1">D1 · Guiado</option>
          <option value="2">D2 · Independiente</option>
          <option value="3">D3 · Variación / Edge Cases</option>
          <option value="4">D4 · Boss Abierto</option>
        </select>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-faint">Canal:</span>
          {(["agent", "web", "api"] as GymChannel[]).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setChannel(ch)}
              className={cn(
                "rounded-md border px-2 py-1 text-[11px] font-medium",
                channel === ch ? "border-accent bg-accent/20 text-accent-text" : "border-line bg-card text-dim",
              )}
            >
              {ch === "agent" ? "Agente" : ch === "web" ? "Chat Web" : "API Key"}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            data-testid="gym-next-instant-btn"
            onClick={() => handleGenerateInstant()}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
          >
            <RefreshCw size={12} /> Nuevo reto inédito
          </button>
        </div>
      </div>

      {/* 3-Channel Generation Bar */}
      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
        <button
          type="button"
          onClick={() => void handleCopyGeneratePrompt("agent")}
          className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-text hover:bg-hover"
        >
          <Copy size={11} /> Generar · Prompt Agente
        </button>
        <button
          type="button"
          onClick={() => void handleCopyGeneratePrompt("web")}
          className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-text hover:bg-hover"
        >
          <Copy size={11} /> Generar · Prompt Web
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGenerateViaApi()}
          className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/15 px-2.5 py-1 font-medium text-accent-text hover:bg-accent/25 disabled:opacity-50"
        >
          <Sparkles size={11} /> Generar · API Key
        </button>
        <span className="text-dim">{activeSeed.variationReason}</span>
      </div>

      {channel === "web" && (
        <div className="flex gap-2">
          <input
            type="text"
            value={webPasteJson}
            onChange={(e) => setWebPasteJson(e.target.value)}
            placeholder="Pega aquí el JSON del ejercicio generado en tu Chat Web…"
            className="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-[11.5px] text-text"
          />
          <button
            type="button"
            disabled={!webPasteJson.trim()}
            onClick={handleImportWebDrill}
            className="rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] font-medium text-text hover:bg-hover disabled:opacity-50"
          >
            Importar ejercicio
          </button>
        </div>
      )}

      {/* Active Drill Card */}
      <article className="space-y-3 rounded-2xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
          <h2 className="text-[16px] font-bold text-text">{drill.title}</h2>
          <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-[11px] text-accent-text">
            D{drill.difficulty} · {drill.lab}
          </span>
        </div>
        <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-text">{drill.statement}</pre>
      </article>

      {/* Specialized Interactive Lab for this Drill */}
      <SpecializedLabHost lab={drill.lab} initialCode={drill.starterCode} onUseAnswer={(val) => setAnswer(val)} />

      {/* Submission Editor + 3-Channel Verification */}
      <div className="space-y-2.5 rounded-2xl border border-line bg-panel p-4">
        <label className="block text-[12px] font-semibold text-text">Tu solución / entrega</label>
        <textarea
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          rows={7}
          spellCheck={false}
          placeholder="Escribe tu plan, código, SQL o exporta desde el laboratorio interactivo de arriba…"
          className="w-full rounded-lg border border-line bg-bg p-3 font-mono text-[12px] text-text focus:border-accent focus:outline-none"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyVerifyPrompt("agent")}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-3 py-1.5 text-[12px] font-medium text-text hover:bg-hover"
          >
            <Copy size={12} /> Verificar · Agente
          </button>
          <button
            type="button"
            onClick={() => void handleCopyVerifyPrompt("web")}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-3 py-1.5 text-[12px] font-medium text-text hover:bg-hover"
          >
            <Copy size={12} /> Verificar · Chat Web
          </button>
          <button
            type="button"
            disabled={busy || !answer.trim()}
            onClick={() => void handleVerifyViaApi()}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
          >
            <CheckCircle2 size={13} /> Verificar · API Key (100/100)
          </button>
        </div>

        {channel === "web" && (
          <div className="flex gap-2 pt-1">
            <input
              type="text"
              value={webGradePaste}
              onChange={(e) => setWebGradePaste(e.target.value)}
              placeholder="Pega aquí el JSON de evaluación de tu Chat Web ({ score, verdict, feedback })…"
              className="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-[11.5px] text-text"
            />
            <button
              type="button"
              disabled={!webGradePaste.trim()}
              onClick={handleImportWebGrade}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11.5px] font-semibold text-emerald-300 disabled:opacity-50"
            >
              Registrar evaluación
            </button>
          </div>
        )}

        {grade && (
          <div
            className={cn(
              "rounded-xl border p-3 text-[12.5px]",
              grade.score >= 100
                ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200"
                : "border-amber-500/50 bg-amber-500/10 text-amber-200",
            )}
          >
            <div className="font-bold">Resultado: {grade.score}/100 ({grade.verdict})</div>
            <p className="mt-1">{grade.feedback}</p>
            {grade.errors.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-[11.5px]">
                {grade.errors.map((err) => <li key={err}>{err}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
