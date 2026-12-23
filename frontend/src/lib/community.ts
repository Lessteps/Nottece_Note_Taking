// Community modules: what the main process and the interface share.
// Each one is a single HTML file, reviewed and approved by the owner of the repository, that runs isolated.

/** What a module can ask for, in the words the user accepts. Its own data needs no permission. */
export const COMMUNITY_PERMISSIONS = {
  "notes:read": "Leer todas tus notas",
  "notes:create": "Crear notas nuevas (no puede cambiar ni borrar las que ya tienes)",
} as const;

export type CommunityPermission = keyof typeof COMMUNITY_PERMISSIONS;

export const isCommunityPermission = (value: unknown): value is CommunityPermission =>
  typeof value === "string" && Object.hasOwn(COMMUNITY_PERMISSIONS, value);

export interface CommunityEntry {
  id: string;
  name: string;
  description: string;
  author: string;
  version: string;
  permissions: CommunityPermission[];
  /** `<id>/<id>-<version>.html`, inside `community-modules/` of the repository. */
  file: string;
  byteLength: number;
  sha256: string;
}

/**
 * - `missing`: approved, not installed. - `active`: installed and up to date.
 * - `outdated`: there is a new version that asks for more permissions, or that could not be downloaded yet.
 * - `blocked`: the installed version was withdrawn; it does not open.
 */
export interface CommunityModule extends CommunityEntry {
  status: "missing" | "active" | "outdated" | "blocked";
  /** Whether the installed version may run. */
  canOpen: boolean;
  /** What the new version asks for and the user has not accepted. */
  newPermissions: CommunityPermission[];
}

export interface CommunityList {
  modules: CommunityModule[];
  /** The catalog could not be read now: these are the last known ones. */
  offline: boolean;
}

export const COMMUNITY_SCHEME = "nvcommunity";
export const COMMUNITY_REPO = "https://github.com/Lessteps/Nottece_Note_Taking/tree/main/community-modules";
export const communitySource = (file: string): string => `https://github.com/Lessteps/Nottece_Note_Taking/blob/main/community-modules/${file}`;
/** The guest page of a module. */
export const communityUrl = (id: string): string => `${COMMUNITY_SCHEME}://${id}/`;
