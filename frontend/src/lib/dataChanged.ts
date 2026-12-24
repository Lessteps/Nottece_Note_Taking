// The chat changes the data of any module from outside its screen. Whoever shows data listens here and reads it
// again; nobody has to know which modules are installed.

import { useEffect, useState } from "react";

const EVENT = "nv-data-changed";

export function announceDataChange(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function onDataChange(reload: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(EVENT, reload);
  return () => window.removeEventListener(EVENT, reload);
}

/** Grows with each change: a screen that reads its own data puts it among what makes it read again. */
export function useDataVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => onDataChange(() => setVersion((v) => v + 1)), []);
  return version;
}
