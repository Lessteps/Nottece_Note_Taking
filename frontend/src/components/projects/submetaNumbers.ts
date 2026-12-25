import type { Issue } from "../../lib/types";

/** Stats of one submeta, worked out from its own tasks. */
export function submetaNumbers(issues: Issue[], now = Date.now()) {
  const done = issues.filter((i) => i.done).length;
  const week = issues.filter((i) => i.done_at && now - new Date(i.done_at).getTime() <= 7 * 864e5).length;
  return {
    total: issues.length,
    done,
    open: issues.length - done,
    overdue: issues.filter((i) => i.overdue && !i.done).length,
    progress: issues.length ? done / issues.length : 0,
    doneThisWeek: week,
    estimate: issues.reduce((n, i) => n + (i.estimate_min ?? 0), 0),
    points: issues.reduce((n, i) => n + (i.points ?? 0), 0),
    pointsDone: issues.filter((i) => i.done).reduce((n, i) => n + (i.points ?? 0), 0),
    estimateDone: issues.filter((i) => i.done).reduce((n, i) => n + (i.estimate_min ?? 0), 0),
  };
}
