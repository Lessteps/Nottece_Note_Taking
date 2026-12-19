import { api } from "../../lib/bridge";
import { useApp } from "../../store/app";

export async function openDailyNote() {
  const s = useApp.getState();
  try {
    const { path } = await api.dailyNote();
    s.refreshTree();
    s.setModule("notas");
    await s.openNote(path);
  } catch (e) {
    s.toast("error", (e as Error).message);
  }
}
