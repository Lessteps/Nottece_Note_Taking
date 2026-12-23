import { useState } from "react";
import { api, type OptionalModuleStatus } from "../../lib/bridge";
import { useApp } from "../../store/app";
import { GhostButton, input, PrimaryButton } from "../common/forms";
import { cn } from "../ui";

type Run = (action: () => Promise<OptionalModuleStatus>, done?: string) => void;

/** Its package is read in the page: the file input is hidden because the system writes its text in its own language. */
export function MeetingImport({ model, busy, run }: { model: OptionalModuleStatus; busy: boolean; run: Run }) {
  return (
    <label className={cn("flex min-h-8 cursor-pointer items-center rounded-lg border border-line px-2.5 py-1.5 text-[13px] text-dim focus-within:outline-2 focus-within:outline-accent hover:bg-hover hover:text-text", busy && "opacity-50")}>
      Importar archivo oficial
      <input type="file" accept=".nvmodule" disabled={busy} className="sr-only" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        run(async () => {
          if (file.size !== model.byteLength) throw new Error(`Selecciona el archivo oficial ${model.fileName}.`);
          const bytes = new Uint8Array(await file.arrayBuffer());
          return api.optionalModuleInstall(btoa(String.fromCharCode(...bytes)));
        });
      }} />
    </label>
  );
}

/** What only the installed meeting template has: its title, turning it off, and creating a note. */
export function MeetingControls({ model, busy, run }: { model: OptionalModuleStatus; busy: boolean; run: Run }) {
  const [title, setTitle] = useState("title" in model ? model.title : "");

  return (
    <div className="space-y-2">
      {model.status === "active" && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-xs text-text">
            Título predeterminado
            <input className={input} value={title} maxLength={60} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <GhostButton disabled={busy || !title.trim() || title === model.title}
            onClick={() => run(async () => {
              const saved = await api.optionalModuleConfigure(title);
              if ("title" in saved) setTitle(saved.title); // it is saved without the extra spaces
              return saved;
            }, "Título guardado")}>Guardar título</GhostButton>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {model.status === "active" && (
          <PrimaryButton disabled={busy || title !== model.title} onClick={() => run(async () => {
            const { path } = await api.optionalModuleCreateNote();
            await useApp.getState().openNote(path);
            return model;
          })}>Crear acta</PrimaryButton>
        )}
        <GhostButton disabled={busy} onClick={() => run(() => api.optionalModuleEnable(model.status === "disabled"))}>
          {model.status === "active" ? "Desactivar" : "Activar"}
        </GhostButton>
      </div>
    </div>
  );
}
