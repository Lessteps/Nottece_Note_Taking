/** The new version of the app, as the interface sees it. `manual`: it has to be downloaded from the release page. */
export type AppUpdateState =
  | { status: "none" }
  | { status: "ready"; version: string; needsPassword: boolean }
  | { status: "manual"; version: string };

export const RELEASES_URL = "https://github.com/Lessteps/Nottece_Note_Taking/releases/latest";
