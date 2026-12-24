// What only the desktop process can do, for the chat: the size of the interface, installing a module, reading the
// open web page. The Electron side gives it (electron/desktopHost.ts); without it, those actions say so.

export interface HostModule {
  id: string;
  name: string;
  /** `included`: this version of the app carries it inside, so it is neither installed nor removed. */
  status: "included" | "active" | "missing" | "outdated" | "damaged";
}

export interface HostPage {
  url: string;
  title: string;
  text: string;
}

export interface DesktopHost {
  /** 100 is the normal size. */
  size(): number;
  /** Moves to the closest size there is, and says which. */
  setSize(percent: number): number;
  modules(): HostModule[];
  install(id: string): Promise<void>;
  /** The data of the module stays in the vault. */
  uninstall(id: string): Promise<void>;
  /** What the open page of the browser shows; null when there is none. */
  page(): Promise<HostPage | null>;
}
