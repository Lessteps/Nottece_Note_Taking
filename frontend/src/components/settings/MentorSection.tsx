import { useEffect } from "react";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { useRouteReview } from "../../store/routeReview";
import { Group, Row, Switch } from "./parts";

export function MentorSection() {
  const review = useRouteReview();
  const testing = useMentorTesting();
  const { hydrate } = testing;
  useEffect(() => { void hydrate(); }, [hydrate]);
  return (
    <Group title="Para revisar y probar">
      <Row label="Modo editor de rutas"
        hint="Abre temas y meses bloqueados para revisar su teoría y práctica. Abrirlos no los completa ni cambia el plan, pero lo que entregues o edites sí se guarda. Queda activo en este equipo hasta que lo desactives.">
        <Switch label="Modo editor de rutas" checked={review.enabled} onChange={review.setEnabled} />
      </Row>
      <Row testId="mentor-testing-mode-toggle" label="Modo testing"
        hint="Permite probar las prácticas diarias sin preparar nada antes. Mientras está activo, nada de lo que hagas dentro de Mentor se guarda.">
        <Switch label="Modo testing" checked={testing.enabled} onChange={(on) => {
          void testing.setEnabled(on);
          useApp.getState().toast("info", on
            ? "Modo testing del Mentor activado: nada dentro del Mentor se guardará."
            : "Modo testing desactivado: el guardado normal del Mentor vuelve a estar activo.");
        }} />
      </Row>
    </Group>
  );
}
