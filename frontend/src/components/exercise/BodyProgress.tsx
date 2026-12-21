// Progreso > Cuerpo: body measurements over time and progress photos side by side.

import { useEffect, useState } from "react";
import { Camera, Plus, Ruler, Trash2 } from "lucide-react";
import { api } from "../../lib/bridge";
import {
  MEASUREMENT_FIELDS,
  MEASUREMENT_LABELS,
  type MeasurementField,
  type MeasurementRecord,
  type ProgressPhoto,
} from "../../lib/exerciseTypes";
import { shortDate, todayIso } from "../../lib/tasks";
import { useApp } from "../../store/app";
import { useExercise } from "../../store/exercise";
import { GhostButton, PrimaryButton } from "../common/forms";
import { cn } from "../ui";

const unit = (f: MeasurementField) => (f === "body_fat" ? "%" : "cm");

/** Change of a field from the first measurement that has it to the latest one. */
export function measurementChange(list: MeasurementRecord[], field: MeasurementField): number | null {
  const withField = list.filter((m) => typeof m[field] === "number");
  if (withField.length < 2) return null;
  return Math.round((withField[withField.length - 1]![field]! - withField[0]![field]!) * 10) / 10;
}

export function BodyMeasurements() {
  const toast = useApp((s) => s.toast);
  const measurements = useExercise((s) => s.profile?.measurements) ?? [];
  const [date, setDate] = useState(() => todayIso());
  const [values, setValues] = useState<Partial<Record<MeasurementField, string>>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const profile = await api.exMeasureAdd({ date, ...values } as Record<string, string>);
      useExercise.setState({ profile });
      setValues({});
      toast("info", "Medidas guardadas");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (d: string) => {
    try {
      useExercise.setState({ profile: await api.exMeasureRemove(d) });
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const used = MEASUREMENT_FIELDS.filter((f) => measurements.some((m) => typeof m[f] === "number"));

  return (
    <section data-body-measurements className="rounded-2xl border border-line bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <div className="grid h-7 w-7 place-items-center rounded-lg bg-sky-500/10 text-sky-400">
          <Ruler size={16} />
        </div>
        <div>
          <h2 className="text-[14.5px] font-semibold text-text">Medidas corporales</h2>
          <p className="text-[11.5px] text-faint">
            La báscula no ve la recomposición: la cintura y el brazo sí. Anota solo las que midas.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <input
          type="date"
          aria-label="Fecha de las medidas"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] text-text"
        />
        {MEASUREMENT_FIELDS.map((f) => (
          <label key={f} className="flex flex-col text-[10.5px] text-faint">
            {MEASUREMENT_LABELS[f]} ({unit(f)})
            <input
              inputMode="decimal"
              aria-label={MEASUREMENT_LABELS[f]}
              value={values[f] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
              className="w-20 rounded-lg border border-line bg-surface px-2 py-1 font-mono text-[12px] text-text"
            />
          </label>
        ))}
        <PrimaryButton onClick={() => void save()} disabled={busy || !Object.values(values).some((v) => v?.trim())}>
          <Plus size={13} /> Guardar medidas
        </PrimaryButton>
      </div>
      {measurements.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[10.5px] uppercase text-faint">
                <th className="px-3 py-1.5">Fecha</th>
                {used.map((f) => (
                  <th key={f} className="px-3 py-1.5 text-right">{MEASUREMENT_LABELS[f]}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {[...measurements].reverse().map((m) => (
                <tr key={m.date} data-measurement-row={m.date} className="border-t border-line/50">
                  <td className="px-3 py-1.5 text-dim">{shortDate(m.date)}</td>
                  {used.map((f) => (
                    <td key={f} className="px-3 py-1.5 text-right font-mono text-text">
                      {typeof m[f] === "number" ? m[f] : "—"}
                    </td>
                  ))}
                  <td className="px-2 text-right">
                    <button
                      type="button"
                      title="Eliminar medidas"
                      onClick={() => void remove(m.date)}
                      className="rounded p-1 text-faint hover:bg-hover hover:text-danger"
                    >
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
              <tr data-measurement-change className="border-t border-line bg-surface/40 text-[11px]">
                <td className="px-3 py-1.5 text-faint">Cambio total</td>
                {used.map((f) => {
                  const c = measurementChange(measurements, f);
                  return (
                    <td key={f} className={cn("px-3 py-1.5 text-right font-mono", c === null ? "text-faint" : "text-dim")}>
                      {c === null ? "—" : `${c > 0 ? "+" : ""}${c} ${unit(f)}`}
                    </td>
                  );
                })}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PhotoThumb({ photo, onRemove, large }: { photo: ProgressPhoto; onRemove?: () => void; large?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api.exPhotoData(photo.file).then((r) => alive && setUrl(r.url)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [photo.file]);
  return (
    <figure data-photo={photo.file} className="relative overflow-hidden rounded-xl border border-line bg-surface">
      {url ? (
        <img src={url} alt={`Foto de progreso del ${photo.date}`} className={cn("w-full object-cover", large ? "h-72" : "h-36")} />
      ) : (
        <div className={cn("grid place-items-center text-[11px] text-faint", large ? "h-72" : "h-36")}>Cargando…</div>
      )}
      <figcaption className="flex items-center justify-between px-2 py-1 text-[11px] text-dim">
        {shortDate(photo.date)}
        {onRemove && (
          <button type="button" title="Eliminar foto" onClick={onRemove} className="rounded p-0.5 text-faint hover:text-danger">
            <Trash2 size={12} />
          </button>
        )}
      </figcaption>
    </figure>
  );
}

export function ProgressPhotos() {
  const toast = useApp((s) => s.toast);
  const photos = useExercise((s) => s.profile?.photos) ?? [];
  const [date, setDate] = useState(() => todayIso());

  const add = async () => {
    try {
      const r = await api.exPhotoPick(date);
      if (r.ok && r.profile) {
        useExercise.setState({ profile: r.profile });
        toast("info", "Foto añadida");
      }
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const remove = async (file: string) => {
    if (!window.confirm("¿Eliminar esta foto? Se borra también su copia en la vault.")) return;
    try {
      useExercise.setState({ profile: await api.exPhotoRemove(file) });
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const first = photos[0];
  const last = photos[photos.length - 1];

  return (
    <section data-progress-photos className="rounded-2xl border border-line bg-card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="grid h-7 w-7 place-items-center rounded-lg bg-violet-500/10 text-violet-400">
            <Camera size={16} />
          </div>
          <div>
            <h2 className="text-[14.5px] font-semibold text-text">Fotos de progreso</h2>
            <p className="text-[11.5px] text-faint">
              Misma luz, misma pose, cada 2–4 semanas. Se guardan dentro de tu vault, no salen de tu equipo.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="Fecha de la foto"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] text-text"
          />
          <GhostButton onClick={() => void add()}>
            <Plus size={13} /> Añadir foto
          </GhostButton>
        </div>
      </div>
      {photos.length === 0 ? (
        <p className="py-6 text-center text-[12.5px] text-faint">Aún no hay fotos. Añade la primera para comparar más adelante.</p>
      ) : (
        <>
          {first && last && first.file !== last.file && (
            <div data-photo-compare className="mb-4 grid grid-cols-2 gap-3">
              <PhotoThumb photo={first} large />
              <PhotoThumb photo={last} large />
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {[...photos].reverse().map((p) => (
              <PhotoThumb key={p.file} photo={p} onRemove={() => void remove(p.file)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
