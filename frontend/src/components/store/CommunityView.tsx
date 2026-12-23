import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { communityUrl, type CommunityModule } from "../../lib/community";
import { Chip, GhostButton, PrimaryButton } from "../common/forms";

/** A community module on screen. Its page runs in another process (electron/communityHost.ts): here there is only the frame. */
export function CommunityView({ module, onBack }: { module: CommunityModule; onBack: () => void }) {
  const [closed, setClosed] = useState(false);
  const header = useRef<HTMLElement>(null);
  const guest = useRef<HTMLElement>(null);
  useEffect(() => header.current?.querySelector("button")?.focus(), []);
  useEffect(() => {
    const view = guest.current;
    if (!view) return;
    const end = () => setClosed(true);
    const events = ["close", "destroyed", "render-process-gone"];
    for (const name of events) view.addEventListener(name, end);
    return () => { for (const name of events) view.removeEventListener(name, end); };
  }, [closed]);
  return (
    <section aria-label={module.name} className="flex min-w-0 flex-1 flex-col bg-bg">
      <header ref={header} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2">
        <GhostButton onClick={onBack}><ArrowLeft size={14} aria-hidden="true" /> Volver a la Tienda</GhostButton>
        <h1 className="min-w-0 truncate text-[14px] font-semibold text-text">{module.name}</h1>
        <Chip>Comunidad</Chip>
        <span className="text-xs text-dim">{`de ${module.author}`}</span>
      </header>
      {closed ? (
        <div role="alert" className="grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center text-[13px] text-dim">
          <p>El módulo se cerró: se actualizó, dejó de funcionar o cambiaste de bóveda.</p>
          <PrimaryButton onClick={() => setClosed(false)}>Volver a abrir</PrimaryButton>
        </div>
      ) : (
        <webview ref={guest} src={communityUrl(module.id)} partition={`community-${module.id}`} className="min-h-0 w-full flex-1 border-none bg-white" />
      )}
    </section>
  );
}
