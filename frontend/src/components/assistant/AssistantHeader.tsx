// The head of the right panel, the same for every assistant: who answers (and a menu to change it),
// the conversation, and the buttons each panel brings.

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { useApp } from "../../store/app";
import { openMenu } from "../ui";
import { useAssistantChoice, type AssistantId } from "../../store/assistantChoice";
import { ASSISTANTS, assistantChoices } from "./assistants";

export function AssistantHeader({ current, title, badges, children }: {
  current: AssistantId;
  title: string;
  badges?: ReactNode;
  children: ReactNode;
}) {
  const module = useApp((s) => s.module);
  const info = useApp((s) => s.info);
  const { name, icon: Icon } = ASSISTANTS[current];
  return (
    <div className="flex-none border-b border-line px-2 py-1">
      <div className="flex h-7 items-center gap-0.5">
        <button
          type="button"
          title="Cambiar de asistente"
          aria-haspopup="menu"
          data-testid="assistant-picker"
          onClick={(e) =>
            openMenu(e, assistantChoices(module, info).map((id) => {
              const { name: label, about: description, icon: ItemIcon } = ASSISTANTS[id];
              return {
                label, description, icon: <ItemIcon size={13} />, hint: id === current ? "activo" : "",
                onSelect: () => useAssistantChoice.getState().pick(id),
              };
            }))
          }
          className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[12.5px] font-semibold text-text hover:bg-hover"
        >
          <Icon size={14} className="flex-none text-accent-text" />
          <span className="truncate" data-testid="assistant-name">{name}</span>
          <ChevronDown size={12} className="flex-none text-faint" />
        </button>
        <span className="flex-1" />
        {children}
      </div>
      <div className="flex min-w-0 items-center gap-1.5 px-1.5 pb-0.5 text-[11.5px] text-dim">
        <span className="min-w-0 truncate" title={title} data-testid="conversation-title">{title}</span>
        {badges}
      </div>
    </div>
  );
}
