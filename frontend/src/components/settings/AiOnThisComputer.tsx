import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { AiConfig, DetectedAi } from "../../lib/types";
import { GhostButton } from "../common/forms";
import { Group, Row } from "./parts";

/** The AI tools installed here and the model servers running here, each one ready to connect with one click. */
export function AiOnThisComputer({ active, connect }: {
  active: AiConfig;
  /** Leaves the app using it, and returns what it answered. */
  connect: (found: DetectedAi) => Promise<string>;
}) {
  const [found, setFound] = useState<DetectedAi[] | null>(null);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ id: string; text: string } | null>(null);
  const look = useCallback(() => {
    setFound(null);
    setResult(null);
    api.aiDetect().then((r) => setFound(r ?? [])).catch(() => setFound([]));
  }, []);
  useEffect(look, [look]);

  const idOf = (d: DetectedAi) => `${d.provider} ${d.base_url ?? ""}`;
  const inUse = (d: DetectedAi) => d.state === "ready" && d.provider === active.provider && (!d.base_url || d.base_url === active.base_url);

  return (
    <Group title="En tu equipo">
      {(found ?? []).map((d) => {
        const id = idOf(d);
        return (
          <Row key={id + d.state} testId="ai-found" label={d.name}
            hint={
              <>
                <span className="break-all">{d.detail}</span>
                {result?.id === id && <span role="status" className="mt-1 block break-words text-text">{result.text}</span>}
              </>
            }>
            {inUse(d) && <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[12px] font-medium text-accent-text">En uso</span>}
            {d.state === "ready" && !inUse(d) && (
              <GhostButton disabled={busy !== ""} aria-label={`Conectar ${d.name}`}
                onClick={async () => {
                  setBusy(id);
                  setResult({ id, text: "Enviando un mensaje de prueba. Puede tardar un poco…" });
                  try {
                    setResult({ id, text: `✓ Conectado. Respondió: ${await connect(d)}` });
                  } catch (e) {
                    setResult({ id, text: `⚠ ${(e as Error).message}` });
                  } finally {
                    setBusy("");
                  }
                }}>
                {busy === id ? "Conectando…" : "Conectar"}
              </GhostButton>
            )}
          </Row>
        );
      })}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <p className="min-w-0 flex-1 basis-60 text-[12px] leading-relaxed text-dim">
          {found === null
            ? "Buscando…"
            : found.length
              ? "Se usan con la sesión que ya tienen: la app no ve ni guarda tus contraseñas. Al conectar se envía un mensaje corto de prueba."
              : "No se encontró ninguna. Si instalas Claude Code, Codex, Antigravity, OpenCode, Ollama o LM Studio, aparecerá aquí."}
        </p>
        <GhostButton disabled={found === null || busy !== ""} onClick={look}>Buscar de nuevo</GhostButton>
      </div>
    </Group>
  );
}
