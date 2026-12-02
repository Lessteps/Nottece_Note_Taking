/** Nombre de carpeta portable; el título visible del tema permanece intacto. */
export function topicFolderName(title: string): string {
  const name = title.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/g, "").replace(/^\.+/, "_").slice(0, 120);
  if (!name || name === "_") return "";
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? `_${name}` : name;
}
