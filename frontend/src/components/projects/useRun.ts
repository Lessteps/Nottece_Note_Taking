import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";

/** Runs an operation of the API and shows its result; false if it failed. */
export function useRun() {
  const reload = useProjects((s) => s.reload);
  const toast = useApp((s) => s.toast);
  return async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      await reload();
      return true;
    } catch (e) {
      toast("error", (e as Error).message);
      return false;
    }
  };
}
