/** The new version of the app, as the interface sees it. `manual`: it has to be downloaded from the release page. */
export type AppUpdateState =
  | { status: "none" }
  | { status: "ready"; version: string; needsPassword: boolean }
  | { status: "manual"; version: string };

/** What came out of looking for a new version by hand. `unsupported`: this copy is not updated from here. */
export type AppUpdateCheck = "available" | "latest" | "failed" | "unsupported";

export interface AppAbout { version: string; /** Whether this copy looks for new versions by itself. */ updates: boolean }

export const RELEASES_URL = "https://github.com/Lessteps/Nottece_Note_Taking/releases/latest";
