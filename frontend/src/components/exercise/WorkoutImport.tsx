// Import workout history from a Strong or Hevy CSV: read the file, map each exercise name to one of
// the routine's (or create it on a weekday, or leave it out), then write. Days already logged stay.

import { useState } from "react";
import { Upload } from "lucide-react";
import { api } from "../../lib/bridge";
import { useApp } from "../../store/app";
import { useExercise } from "../../store/exercise";
import { GhostButton, Modal, PrimaryButton } from "../common/forms";

type Preview = Awaited<ReturnType<typeof api.exImportPreview>>;

const DAYS: Array<[string, string]> = [
  ["lunes", "lunes"], ["martes", "martes"], ["miercoles", "miércoles"], ["jueves", "jueves"],
  ["viernes", "viernes"], ["sabado", "sábado"], ["domingo", "domingo"],
];

export function WorkoutImport({ onImported }: { onImported?: () => void }) {
  const toast = useApp((s) => s.toast);
  const list = useExercise((s) => s.list);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [unit, setUnit] = useState<"kg" | "lb">("kg");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const close = () => {
    setOpen(false);
    setText("");
    setPreview(null);
    setMapping({});
  };

  const load = async (csv: string, u: "kg" | "lb") => {
    try {
      const p = await api.exImportPreview(csv, u);
      setPreview(p);
      setMapping(Object.fromEntries(p.names.map((n) => [n.name, n.match ?? "skip"])));
    } catch (e) {
      setPreview(null);
      toast("error", (e as Error).message);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const csv = await file.text();
    setText(csv);
    await load(csv, unit);
  };

  const apply = async () => {
    setBusy(true);
    try {
      const r = await api.exImportApply(text, unit, mapping);
      toast(
        "info",
        `Importados ${r.imported} registros de ${r.days} días` +
          (r.kept ? ` · ${r.kept} ya anotados se dejaron como estaban` : "") +
          (r.created.length ? ` · ${r.created.length} ejercicios nuevos` : ""),
      );
      await useExercise.getState().refresh();
      onImported?.();
      close();
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const chosen = Object.values(mapping).filter((v) => v !== "skip").length;

  return (
    <>
      <GhostButton data-import-open onClick={() => setOpen(true)}>
        <Upload size={13} /> Importar de Strong o Hevy
      </GhostButton>
      {open && (
        <Modal
          title="Importar historial (CSV)"
          width={720}
          onClose={close}
          footer={
            <>
              <span className="text-[11.5px] text-faint">Los días que ya tienes anotados no se tocan.</span>
              <PrimaryButton className="ml-auto" data-import-apply disabled={!preview || chosen === 0 || busy} onClick={() => void apply()}>
                Importar {chosen > 0 ? `${chosen} ejercicios` : ""}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[12.5px] text-dim">
            En Strong o Hevy: Ajustes → Exportar datos. Elige aquí el archivo .csv que te da la app.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Archivo CSV"
              onChange={(e) => void onFile(e.target.files?.[0])}
              className="text-[12px] text-dim"
            />
            <label className="flex items-center gap-1.5 text-[12px] text-dim">
              Cargas de Strong en
              <select
                aria-label="Unidad de Strong"
                value={unit}
                onChange={(e) => {
                  const u = e.target.value as "kg" | "lb";
                  setUnit(u);
                  if (text) void load(text, u);
                }}
                className="rounded-md border border-line bg-card px-1 py-0.5 text-[12px] text-text"
              >
                <option value="kg">kg</option>
                <option value="lb">libras</option>
              </select>
            </label>
          </div>
          {preview && (
            <>
              <p data-import-summary className="text-[12.5px] text-text">
                {preview.source === "strong" ? "Strong" : "Hevy"}: {preview.workouts} entrenamientos, del {preview.first} al {preview.last}
                {preview.skipped_rows > 0 && ` · ${preview.skipped_rows} filas sin fecha o sin ejercicio se ignoran`}.
              </p>
              <table className="w-full text-[12px]">
                <thead className="text-left text-[10.5px] uppercase text-faint">
                  <tr>
                    <th className="py-1 font-normal">En el archivo</th>
                    <th className="font-normal">Series</th>
                    <th className="font-normal">Va a</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.names.map((n) => (
                    <tr key={n.name} data-import-name={n.name} className="border-t border-line">
                      <td className="py-1.5 text-text">{n.name}</td>
                      <td className="font-mono text-dim">{n.sets}</td>
                      <td>
                        <select
                          aria-label={`Destino de ${n.name}`}
                          value={mapping[n.name] ?? "skip"}
                          onChange={(e) => setMapping((m) => ({ ...m, [n.name]: e.target.value }))}
                          className="w-full rounded-md border border-line bg-card px-1 py-0.5 text-[12px] text-text"
                        >
                          <option value="skip">No importar</option>
                          <optgroup label="Tu rutina">
                            {list.map((e) => (
                              <option key={e.id} value={e.id}>{e.name} ({e.day})</option>
                            ))}
                          </optgroup>
                          <optgroup label="Crear ejercicio nuevo">
                            {DAYS.map(([key, label]) => (
                              <option key={key} value={`new:${key}`}>Crear el {label}</option>
                            ))}
                          </optgroup>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
