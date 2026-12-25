// What the rest of the app shares with the tasks: it stays when the Tasks module is not installed.

export const STATUS_TODO = "Sin empezar";
export const STATUS_DOING = "En progreso";
export const STATUS_DONE = "Completado";
export const STATUS_BLOCK = "Bloqueado";
export const STATUSES = [STATUS_TODO, STATUS_DOING, STATUS_DONE, STATUS_BLOCK] as const;

export const STATUS_COLORS: Record<string, string> = {
  [STATUS_TODO]: "#8b8b96",
  [STATUS_DOING]: "#2383e2",
  [STATUS_DONE]: "#4ade80",
  [STATUS_BLOCK]: "#f2555a",
};

export const PRIORITY_MAX = 3;

export function parseDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const s = String(value).trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (Number.isNaN(d.getTime()) || d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

export function parseDt(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  const s = String(value).trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = m[6] ? Number(m[6]) : 0;
  if (hour > 23 || min > 59 || sec > 59) return null;
  const d = new Date(year, month - 1, day, hour, min, sec);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== min ||
    d.getSeconds() !== sec
  ) {
    return null;
  }
  return d;
}
