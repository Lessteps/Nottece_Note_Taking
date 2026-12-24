// What the chat looked at to answer. It is read-only and already done; the person sees which data was used.

import { Loader2, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { ChatLookup, ChatSkill } from "../../lib/chatActions";
import { useApp } from "../../store/app";

/** The values of a question, the way people read them: dates, a search, a name. */
function detail(body: string): string {
  try {
    const query = JSON.parse(body) as Record<string, unknown>;
    // Entering links: the numbers and the reading they come from mean nothing to a person.
    if (Array.isArray(query.enter)) return query.enter.length > 1 ? `lee ${query.enter.length} resultados` : "entra en un enlace";
    return Object.entries(query).filter(([k, v]) => k !== "ask" && k !== "action" && (typeof v === "string" || typeof v === "number") && v !== "").map(([, v]) => String(v)).join(" · ").slice(0, 120);
  } catch {
    return "";
  }
}

/** `live`: the answer is still being written, so the last one may not be answered yet. */
export function Lookups({ lookups, live = false }: { lookups: ChatLookup[]; live?: boolean }) {
  const [skills, setSkills] = useState<ChatSkill[]>([]);
  const info = useApp((s) => s.info);
  const some = lookups.length > 0;
  useEffect(() => {
    if (!some) return;
    let alive = true;
    api.chatSkills().then((r) => { if (alive && Array.isArray(r?.skills)) setSkills(r.skills); }).catch(() => undefined);
    return () => { alive = false; };
  }, [some, info]);
  if (!some) return null;
  return (
    <ul aria-label="Datos consultados" data-testid="lookups" className="mb-1.5 space-y-0.5">
      {lookups.map(({ fence, body }, i) => {
        const name = skills.find((s) => s.asks === fence)?.name ?? "Datos de la app";
        const about = detail(body);
        return (
          <li key={i} className="flex items-center gap-1.5 text-[11.5px] text-faint">
            {live && i === lookups.length - 1 ? <Loader2 size={11} className="flex-none animate-spin" /> : <Search size={11} className="flex-none" />}
            <span className="min-w-0 truncate" title={about}>{name}{about && ` · ${about}`}</span>
          </li>
        );
      })}
    </ul>
  );
}
