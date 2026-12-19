import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { AiConfig, AiProvider } from "../../lib/types";
import { useApp } from "../../store/app";
import { useAssistant } from "../../store/assistant";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";

export function AiSettingsDialog() {
  const open = useAssistant((s) => s.settingsOpen);
  const setOpen = useAssistant((s) => s.setSettings);
  const loadModels = useAssistant((s) => s.loadModels);
  const toast = useApp((s) => s.toast);
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [cfg, setCfg] = useState<AiConfig | null>(null);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!open) return;
    setKey("");
    setStatus("");
    api.aiSettings()
      .then((r) => {
        setProviders(r.providers);
        setCfg(r.config);
        setModels(r.models ?? []);
      })
      .catch((e) => toast("error", (e as Error).message));
  }, [open, toast]);
  if (!open || !cfg) return null;
  const info = providers.find((p) => p.key === cfg.provider);
  const claudeCode = cfg.provider === "claude_code";
  const save = async (andTest = false) => {
    try {
      const saved = await api.aiSettingsSave({ ...cfg, ...(key ? { api_key: key } : {}) });
      setCfg(saved);
      setKey("");
      await loadModels();
      if (andTest) {
        setStatus("Probando…");
        const r = await api.aiTest();
        setStatus(`✓ ${r.reply}`);
      } else setOpen(false);
    } catch (e) {
      setStatus(`⚠ ${(e as Error).message}`);
    }
  };
  return (
    <Modal
      title="¿Cómo quieres conectar la IA?"
      onClose={() => setOpen(false)}
      width={520}
      footer={
        <>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-dim">{status}</span>
          <GhostButton onClick={() => void save(true)}>Probar</GhostButton>
          <PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton>
        </>
      }
    >
      <Field label="Proveedor">
        <select
          className={input}
          value={cfg.provider}
          onChange={(e) => {
            const p = providers.find((x) => x.key === e.target.value)!;
            setCfg({
              ...cfg,
              provider: p.key,
              base_url: p.default_url || cfg.base_url,
              model: p.default_model || cfg.model,
            });
            setModels(p.default_models ?? []);
          }}
        >
          {providers.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
      </Field>
      {info && <p className="text-[12px] text-dim">{info.hint}</p>}
      {!info?.bridge && (
        <>
          {!claudeCode && (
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
                  await api.aiSettingsSave(cfg);
                  const ms = await api.aiModels();
                  setModels(ms.length ? ms : info?.default_models ?? []);
                  setStatus(ms.length ? `${ms.length} modelos disponibles` : "El servidor no devolvió modelos.");
                } catch (e) {
                  setStatus(`⚠ ${(e as Error).message}`);
                }
              }}
            >
              Buscar modelos
            </GhostButton>
          </div>
          {claudeCode ? (
            <>
              <Field label="Ruta de Claude Code (opcional)">
                <input
                  className={input}
                  value={cfg.claude_path ?? ""}
                  placeholder="Vacío = autodetectar (PATH o %APPDATA%\npm)"
                  onChange={(e) => setCfg({ ...cfg, claude_path: e.target.value })}
                />
              </Field>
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
                placeholder={cfg.has_key ? "•••••••• (déjalo vacío para conservarla)" : "sk-… (DeepSeek, OpenAI o Anthropic)"}
                onChange={(e) => setKey(e.target.value)}
              />
              {cfg.has_key && (
                <GhostButton
                  onClick={async () => {
                    const c = await api.aiSettingsSave({ ...cfg, clear_key: true });
                    setCfg(c);
                  }}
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
    </Modal>
  );
}
