/** Session order is kept in this window only; it does not change saved progress. */
const SESSION_KEY = "nv.practice.session.v1";
type Session = { vault: string; paths: string[] };
export function rememberPracticeSession(vault: string, exercises: Array<{ path: string }>) {
  const paths = exercises.map((item) => item.path).filter(Boolean);
  if (!paths.length) return;
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ vault, paths })); } catch { /* navigation can fall back to the topic */ }
}
/** null means no matching session; an empty string means this is its last exercise. */
export function nextInPracticeSession(vault: string, current: string): string | null {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null") as Session | null;
    if (!session || session.vault !== vault || !Array.isArray(session.paths)) return null;
    const index = session.paths.indexOf(current);
    return index < 0 ? null : session.paths[index + 1] || "";
  } catch { return null; }
}
export function nextInTopic(exercises: Array<{ path: string; mode_id?: string; skill_id?: string; difficulty: number }>, current: string): string {
  const item = exercises.find((entry) => entry.path === current);
  if (!item || (!item.skill_id && !item.mode_id)) return "";
  const matches = exercises.filter((entry) => entry.difficulty === item.difficulty && (item.skill_id ? entry.skill_id === item.skill_id : entry.mode_id === item.mode_id));
  const index = matches.findIndex((entry) => entry.path === current);
  return matches[index + 1]?.path ?? "";
}
