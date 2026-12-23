export function formatSize(bytes: number): string {
  const [value, unit] = bytes >= 1_000_000 ? [bytes / 1_000_000, "MB"] : [Math.max(bytes / 1000, 0.1), "KB"];
  return `${value.toLocaleString("es", { maximumFractionDigits: 1 })} ${unit}`;
}
