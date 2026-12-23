import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { toggleFace } from "../../lib/panelFaces";
import type { AiConfig, AiProvider, AiSaved, DetectedAi } from "../../lib/types";
import { useApp } from "../../store/app";
import { useAssistant } from "../../store/assistant";
import { useSkillsPanel } from "../../store/skillsPanel";
import { Field, GhostButton, input, PrimaryButton } from "../common/forms";
import { AiOnThisComputer } from "./AiOnThisComputer";
import { openFromSettings } from "./openFromSettings";
import { Group, Row } from "./parts";

const KINDS: { label: string; has: (p: AiProvider) => boolean }[] = [
  { label: "Instaladas en tu equipo (sin API key)", has: (p) => Boolean(p.cli) },
  { label: "Servidores de modelos (locales o propios)", has: (p) => !p.cli && !p.bridge && !p.needs_key },
  { label: "Servicios con API key", has: (p) => p.needs_key },
  { label: "Copiar y pegar en su web", has: (p) => p.bridge },
];

type Fields = Parameters<typeof api.aiSettingsSave>[0];

/** The provider every assistant of the app uses. It is saved with its button: a half-written key must not be. */
export function AiSection() {
  const loadModels = useAssistant((s) => s.loadModels);
  const toast = useApp((s) => s.toast);
  const [providers, setProviders] = useState<AiProvider[]>([]);
  /** What is on screen, which may not be saved yet, and what the app is using. */
  const [cfg, setCfg] = useState<AiConfig | null>(null);
  const [active, setActive] = useState<AiConfig | null>(null);
  const [saved, setSaved] = useState<Record<string, AiSaved>>({});
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  useEffect(() => {
    api.aiSettings()
      .then((r) => {
        setProviders(r.providers);
        setCfg(r.config);
        setActive(r.config);
        setSaved(r.saved ?? {});
        setModels(r.models ?? []);
      })
      .catch((e) => toast("error", (e as Error).message));
  }, [toast]);
  if (!cfg || !active) return null;
  const info = providers.find((p) => p.key === cfg.provider);
  const claudeCode = cfg.provider === "claude_code";
  const tool = Boolean(info?.cli);
  const apply = async (fields: Fields) => {
    const now = await api.aiSettingsSave(fields);
    setCfg(now);
    setActive(now);
    setSaved((s) => ({ ...s, [now.provider]: { base_url: now.base_url, model: now.model, has_key: now.has_key } }));
    setKey("");
    await loadModels();
    return now;
  };
  const connect = async (d: DetectedAi): Promise<string> => {
    const before = active;
    const last = saved[d.provider]?.model;
    const model = d.models ? (last && d.models.includes(last) ? last : d.models[0]) : undefined;
    await apply({ provider: d.provider, ...(d.base_url ? { base_url: d.base_url } : {}), ...(model ? { model } : {}) });
    setModels(d.models ?? providers.find((p) => p.key === d.provider)?.default_models ?? []);
    setStatus("");
    try {
      return (await api.aiTest()).reply;
    } catch (e) {
      // What was working stays working.
      await apply({ provider: before.provider, base_url: before.base_url, model: before.model });
      setModels(providers.find((p) => p.key === before.provider)?.default_models ?? []);
      throw e;
    }
  };
  const save = async (andTest = false) => {
    try {
      await apply({ ...cfg, ...(key ? { api_key: key } : {}) });
      if (andTest) {
        setStatus("Probando…");
        const r = await api.aiTest();
        setStatus(`✓ ${r.reply}`);
      } else setStatus("✓ Guardado");
    } catch (e) {
      setStatus(`⚠ ${(e as Error).message}`);
    }
  };
  return (
    <>
    <AiOnThisComputer active={active} connect={connect} />
    <Group title="Conexión">
      <div className="space-y-3.5 p-4">
      <Field label="Proveedor">
        <select
          className={input}
          value={cfg.provider}
          onChange={(e) => {
            const p = providers.find((x) => x.key === e.target.value)!;
            const last = saved[p.key];
            setCfg({
              ...cfg,
              provider: p.key,
              base_url: last?.base_url || p.default_url || cfg.base_url,
              model: last?.model || p.default_model || cfg.model,
              has_key: last?.has_key ?? false,
            });
            setKey("");
            setStatus("");
            setModels(p.default_models ?? []);
          }}
        >
          {KINDS.map((k) => (
            <optgroup key={k.label} label={k.label}>
              {providers.filter(k.has).map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      {info && <p className="text-[12px] text-dim">{info.hint}</p>}
      {!info?.bridge && (
        <>
          {!tool && (
            <Field label="URL del servidor">
              <input className={input} value={cfg.base_url} onChange={(e) => setCfg({ ...cfg, base_url: e.target.value })} />
            </Field>
          )}
          <div className="flex items-end gap-2">
            <Field label="Modelo" className="flex-1">
              <input
                className={input}
                list="nv-ai-models"
                value={cfg.model}
                onChange={(e) => setCfg({ ...cfg, model: e.target.value })}
              />
              <datalist id="nv-ai-models">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </Field>
            <GhostButton
              onClick={async () => {
                try {
                  await apply({ ...cfg, ...(key ? { api_key: key } : {}) });
                  setStatus("Buscando…");
                  const ms = await api.aiModels(true);
                  setModels(ms.length ? ms : info?.default_models ?? []);
                  setStatus(ms.length ? (ms.length === 1 ? "1 modelo disponible" : `${ms.length} modelos disponibles`) : "El servidor no devolvió modelos.");
                } catch (e) {
                  setStatus(`⚠ ${(e as Error).message}`);
                }
              }}
            >
              Buscar modelos
            </GhostButton>
          </div>
          {tool ? (
            <>
              {claudeCode && <Field label="Ruta de Claude Code (opcional)">
                <input
                  className={input}
                  value={cfg.claude_path ?? ""}
                  placeholder="Vacío = autodetectar (PATH o %APPDATA%\npm)"
                  onChange={(e) => setCfg({ ...cfg, claude_path: e.target.value })}
                />
              </Field>}
              <Field label="Tiempo máximo por respuesta (s)">
                <input
                  type="number"
                  min={10}
                  max={1800}
                  className={input}
                  value={cfg.claude_timeout_s ?? 180}
                  onChange={(e) => setCfg({ ...cfg, claude_timeout_s: Number(e.target.value) })}
                />
              </Field>
            </>
          ) : (
            <>
          <Field label={`API key${cfg.has_key ? " (guardada)" : ""}`}>
            <div className="flex gap-2">
              <input
                type="password"
                className={input}
                value={key}
                autoComplete="off"
                placeholder={cfg.has_key ? "•••••••• (déjalo vacío para conservarla)" : "Pega aquí la clave del proveedor"}
                onChange={(e) => setKey(e.target.value)}
              />
              {cfg.has_key && (
                <GhostButton
                  onClick={() => void apply({ ...cfg, clear_key: true }).catch((e) => toast("error", (e as Error).message))}
                >
                  Borrar
                </GhostButton>
              )}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Temperatura">
              <input
                type="number"
                step={0.1}
                min={0}
                max={2}
                className={input}
                value={cfg.temperature}
                onChange={(e) => setCfg({ ...cfg, temperature: Number(e.target.value) })}
              />
            </Field>
            <Field label="Máx. tokens">
              <input
                type="number"
                min={64}
                max={32000}
                className={input}
                value={cfg.max_tokens}
                onChange={(e) => setCfg({ ...cfg, max_tokens: Number(e.target.value) })}
              />
            </Field>
          </div>
          <p className="text-[12px] text-dim">Los modelos más nuevos de Claude y OpenAI eligen la temperatura por su cuenta.</p>
            </>
          )}
        </>
      )}
      <label className="flex items-center gap-2 text-[12.5px] text-dim">
        <input
          type="checkbox"
          checked={cfg.include_note}
          onChange={(e) => setCfg({ ...cfg, include_note: e.target.checked })}
        />{" "}
        Enviar la nota abierta como contexto
      </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span role="status" className="min-w-0 flex-1 basis-40 break-words text-[12px] text-dim">{status}</span>
        <GhostButton onClick={() => void save(true)}>Guardar y probar</GhostButton>
        <PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton>
      </div>
    </Group>
    <Group title="Instrucciones">
      <Row label="Instrucciones de generación" hint="Lo que la IA sigue al crear tus notas, mapas y prácticas. Puedes leerlas, cambiarlas y volver a una versión anterior.">
        <GhostButton onClick={() => {
          openFromSettings("notas");
          if (!useSkillsPanel.getState().open) toggleFace("skills");
        }}>Abrir</GhostButton>
      </Row>
    </Group>
    </>
  );
}
