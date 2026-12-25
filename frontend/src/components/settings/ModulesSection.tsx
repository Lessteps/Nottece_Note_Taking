import { Store } from "lucide-react";
import { OFFICIAL_MODULES, officialPlace } from "../../lib/moduleCatalog";
import { isModuleAvailable, useApp } from "../../store/app";
import { GhostButton, PrimaryButton } from "../common/forms";
import { openFromSettings } from "./openFromSettings";
import { Group, Row } from "./parts";

export function ModulesSection() {
  const info = useApp((s) => s.info);
  const installed = OFFICIAL_MODULES.filter((m) => isModuleAvailable(m.id, info));
  return (
    <>
      <Group>
        <Row label="Tienda" hint="Instala, actualiza o desinstala módulos, y elige qué hacer con sus datos.">
          <PrimaryButton onClick={() => openFromSettings("tienda")}><Store size={14} /> Abrir la Tienda</PrimaryButton>
        </Row>
      </Group>
      <Group title={`Instalados (${installed.length} de ${OFFICIAL_MODULES.length})`}>
        {installed.map((m) => { const place = officialPlace(m.id); return (
          <Row key={m.id} label={m.name} hint={m.description}>
            {place && <GhostButton aria-label={`Abrir ${m.name}`} onClick={() => openFromSettings(place)}>Abrir</GhostButton>}
          </Row>
        ); })}
        {!installed.length && <p className="px-4 py-3 text-[13px] text-dim">No hay módulos instalados. Las notas, las tareas y el calendario ya vienen con la app.</p>}
      </Group>
    </>
  );
}
