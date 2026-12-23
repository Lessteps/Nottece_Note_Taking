import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { isModuleAvailable, useApp } from "../../store/app";
import { GhostButton, inputBase } from "../common/forms";
import { openFromSettings } from "./openFromSettings";
import { Group, Row, Switch } from "./parts";

export function RemindersSection() {
  const toast = useApp((s) => s.toast);
  const exercise = useApp((s) => isModuleAvailable("ejercicio", s.info));
  const [review, setReview] = useState<{ enabled: boolean; hour: number } | null>(null);
  const fail = (e: unknown) => toast("error", (e as Error).message);
  useEffect(() => { api.studyReviewSettings().then(setReview).catch((e) => toast("error", (e as Error).message)); }, [toast]);
  const save = (next: { enabled: boolean; hour: number }) => {
    setReview(next);
    void api.studyReviewSettingsSet(next).then(setReview).catch((e) => { setReview(review); fail(e); });
  };
  const test = async () => {
    try {
      const { supported } = await api.studyReviewNotifyTest();
      toast(supported ? "info" : "error", supported
        ? "Aviso enviado. Si no aparece, revisa las notificaciones y el modo «No molestar» de tu sistema."
        : "Este sistema no permite avisos desde la app.");
    } catch (e) { fail(e); }
  };

  return (
    <Group title="Avisos en el escritorio">
      {review && <>
        <Row label="Repasos pendientes" hint="Un aviso por cada tema que toca repasar, solo mientras la app está abierta.">
          <Switch label="Repasos pendientes" checked={review.enabled} onChange={(enabled) => save({ ...review, enabled })} />
        </Row>
        <Row label="Avisar a partir de las">
          <select aria-label="Avisar a partir de las" className={inputBase} disabled={!review.enabled} value={review.hour} onChange={(e) => save({ ...review, hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
          </select>
        </Row>
      </>}
      {exercise && (
        <Row label="Entrenamiento y racha" hint="Se activan junto a tu racha, en el módulo Ejercicio.">
          <GhostButton onClick={() => openFromSettings("ejercicio")}>Abrir Ejercicio</GhostButton>
        </Row>
      )}
      <Row label="Probar los avisos" hint="Envía uno ahora para ver si tu sistema los muestra.">
        <GhostButton onClick={() => void test()}>Enviar un aviso</GhostButton>
      </Row>
    </Group>
  );
}
