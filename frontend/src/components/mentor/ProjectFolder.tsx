// Mentor — botón «Crear carpeta del proyecto»: deja el proyecto como carpeta propia dentro de la ruta (`<Materia>/Mentor/Ruta …/<n>. <Área>/<n>.k <tipo>/<proyecto>/`)
// con su plantilla de archivos .md (README, especificación, plan, bitácora, entrega…). Nunca sobrescribe: si ya existe, solo la abre.

import { FolderPlus, FileText } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/bridge";
import { mentorAssignment } from "../../lib/pomodoro";
import { useApp } from "../../store/app";
import { usePomodoro } from "../../store/pomodoro";
import { GhostButton } from "../common/forms";
import { FolderOpenMenu } from "./FolderOpenMenu";

type Project = Record<string, unknown>;

export function ProjectFolder({ planId, areaKeys, project, label = "Crear carpeta del proyecto", testid = "project-folder", pomodoro }: {
  planId: string;
  areaKeys: string[];
  /** el proyecto tal como lo entiende `sanitizeProject` (kind, title, description, sections…); sin él solo se prepara la estructura de la ruta */
  project?: Project;
  label?: string;
  testid?: string;
  /** al crear (o reabrir) la carpeta, la pieza queda asignada al Pomodoro como Proyecto de esa área: el bloque nace con su tipo y su área */
  pomodoro?: { folder: string; title: string; areaKey: string };
}) {
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ dirs: string[]; readme: string; existed: boolean; repoDirs: Array<{ area: string; dir: string }> } | null>(null);
  const toast = useApp.getState().toast;

  const create = async (): Promise<void> => {
    setBusy(true);
    try {
      const r = await api.mentorProjectsScaffold({ id: planId, areaKeys, ...(project ? { project } : {}) });
      const dirs = r.projects.map((p) => p.dir);
      const readme = r.projects[0]?.readme ?? `${r.route}/README.md`;
      const fresh = r.projects.some((p) => p.created.length > 0);
      const repoDirs = r.projects.flatMap((p) => p.repoDir ? [{ area: p.area, dir: p.repoDir }] : []);
      useApp.getState().refreshTree?.();
      if (pomodoro) usePomodoro.getState().assignTopic(mentorAssignment("project", pomodoro));
      setMade({ dirs: dirs.length ? dirs : [r.route], readme, existed: !!project && !fresh, repoDirs });
      toast("info", !project ? "Estructura de la ruta lista en Mentor." : repoDirs.length ? "Notas de planificación y espacio de código preparados; no se sobrescribieron archivos." : fresh ? `Carpeta creada en ${r.projects.length === 1 ? r.projects[0]!.area : `${r.projects.length} áreas`}.` : "La carpeta ya existía: no se tocó nada.");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid={testid}>
      <GhostButton onClick={() => void create()} disabled={busy} data-testid={`${testid}-create`}>
        <FolderPlus size={15} aria-hidden /> {busy ? "Creando…" : made ? "Volver a revisar" : label}
      </GhostButton>
      {made && (
        <>
          <GhostButton onClick={() => void useApp.getState().openNote(made.readme)} data-testid={`${testid}-readme`}>
            <FileText size={15} aria-hidden /> Abrir README
          </GhostButton>
          <FolderOpenMenu dir={made.dirs[0]!} testid={`${testid}-folder`} />
          {made.repoDirs.map((p) => <GhostButton key={p.dir} data-testid={`${testid}-repo`} onClick={() => void api.mentorDailyWorkdirReveal(planId, p.dir).catch((e: Error) => toast("error", e.message))}><FolderPlus size={15} aria-hidden /> Abrir código en repositorio · {p.area}</GhostButton>)}
          {made.repoDirs.length > 0 && <span className="text-[12.5px] text-dim">Las notas de planificación y progreso están en la vault; el código y las pruebas van en el repositorio.</span>}
          {made.existed && <span className="text-[12.5px] text-dim">{made.repoDirs.length ? "Las notas ya existían; no se sobrescribieron." : "Ya existía; no se sobrescribió."}</span>}
        </>
      )}
    </div>
  );
}
