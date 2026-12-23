import type { Plugin } from "vite";

export function hostedFiles(): Map<string, Set<string>>;
export function publishHost(): Plugin;
export function useHost(): Plugin;
