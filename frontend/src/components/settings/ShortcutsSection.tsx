import { SHORTCUTS } from "../../lib/shortcuts";
import { Kbd } from "../ui";
import { Group } from "./parts";

export function ShortcutsSection() {
  return <>{SHORTCUTS.map(({ group, keys }) => (
    <Group key={group} title={group}>
      <ul className="divide-y divide-line">
        {keys.map(([key, label]) => (
          <li key={key} className="flex items-center justify-between gap-4 px-4 py-2 text-[13px] text-text"><span>{label}</span><Kbd>{key}</Kbd></li>
        ))}
      </ul>
    </Group>
  ))}</>;
}
