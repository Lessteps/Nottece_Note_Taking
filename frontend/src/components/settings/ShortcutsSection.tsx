import { NOTES_SHORTCUTS, SHORTCUTS } from "../../lib/shortcuts";
import { isModuleAvailable, useApp } from "../../store/app";
import { Kbd } from "../ui";
import { Group } from "./parts";

export function ShortcutsSection() {
  const notes = useApp((s) => isModuleAvailable("notas", s.info));
  return <>{SHORTCUTS.map(({ group, keys }) => (
    <Group key={group} title={group}>
      <ul className="divide-y divide-line">
        {keys.filter(([key]) => notes || !NOTES_SHORTCUTS.includes(key)).map(([key, label]) => (
          <li key={key} className="flex items-center justify-between gap-4 px-4 py-2 text-[13px] text-text"><span>{label}</span><Kbd>{key}</Kbd></li>
        ))}
      </ul>
    </Group>
  ))}</>;
}
