import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { AngleBackend, GpuStatus } from "../../lib/types";
import { useApp } from "../../store/app";
import { inputBase, PrimaryButton } from "../common/forms";
import { Choice, Group, Row } from "./parts";
import { useRendering } from "./useRendering";

const ANGLE_OPTIONS: Array<{ value: AngleBackend; label: string }> = [
  { value: "default", label: "Automático (recomendado)" },
  { value: "d3d11", label: "Direct3D 11" },
  { value: "d3d11on12", label: "D3D11on12" },
  { value: "gl", label: "OpenGL" },
  { value: "d3d9", label: "Direct3D 9" },
  { value: "vulkan", label: "Vulkan" },
];
const MODES = [{ id: "auto", label: "Automático" }, { id: "hardware", label: "Tarjeta gráfica" }, { id: "software", label: "Procesador" }] as const;

export function PerformanceSection() {
  const { rendering, update, restartNeeded } = useRendering();
  const [gpu, setGpu] = useState<GpuStatus | null>(null);
  const [relaunching, setRelaunching] = useState(false);
  useEffect(() => { api.gpuStatus().then(setGpu).catch(() => setGpu({ features: {}, active: [], angle: "" })); }, []);
  const hardware = [gpu?.features?.gpu_compositing, gpu?.features?.["gpu compositing"]].includes("enabled");
  const relaunch = async () => {
    setRelaunching(true);
    try {
      await api.relaunchApp();
    } catch (e) {
      setRelaunching(false);
      useApp.getState().toast("error", (e as Error).message);
    }
  };

  return (
    <>
      {restartNeeded && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-[13px] text-text">
          <span className="min-w-0 flex-1 basis-52">El cambio se aplica al reiniciar la app.</span>
          <PrimaryButton onClick={() => void relaunch()} disabled={relaunching}>{relaunching ? "Reiniciando…" : "Reiniciar ahora"}</PrimaryButton>
        </div>
      )}
      <Group title="Gráficos">
        <Row label="Quién dibuja la app" hint="Automático es lo mejor para casi todos los equipos. Cámbialo solo si ves parpadeos o la pantalla en negro.">
          <Choice label="Quién dibuja la app" value={rendering.mode} options={MODES} onChange={(mode) => void update({ mode })} />
        </Row>
        <Row label="Sistema de gráficos (ANGLE)" hint={rendering.mode === "software" ? "No se usa cuando dibuja el procesador." : "Con qué tecnología dibuja la tarjeta gráfica."}>
          <select aria-label="Sistema de gráficos (ANGLE)" className={`${inputBase} disabled:opacity-50`} disabled={rendering.mode === "software"} value={rendering.angle}
            onChange={(e) => void update({ angle: e.target.value as AngleBackend })}>
            {ANGLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Row>
      </Group>
      <Group title="Ahora mismo">
        <Row label={!gpu ? "Consultando…" : hardware ? "Dibuja la tarjeta gráfica" : "Dibuja el procesador"}
          hint={gpu && <>
            {gpu.active.length > 0 && <span className="block break-words font-mono text-[11.5px]">{gpu.active.join(", ")}</span>}
            {gpu.angle && <span className="block break-words font-mono text-[11.5px]">{gpu.angle}</span>}
            {!hardware && <span className="block">Si la app va lenta, activa «Reducir efectos visuales» en Apariencia.</span>}
          </>} />
      </Group>
    </>
  );
}
