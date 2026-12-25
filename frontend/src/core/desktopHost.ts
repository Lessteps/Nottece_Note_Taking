// What only the desktop process can do, for the chat: the size of the interface, installing a module, reading the
// open web page. The Electron side gives it (electron/desktopHost.ts); without it, those actions say so.

import type { PageField, PageItem, PageReading } from "./pageTool.js";

export interface HostModule {
  id: string;
  name: string;
  /** `included`: this version of the app carries it inside, so it is neither installed nor removed. */
  status: "included" | "active" | "missing" | "outdated" | "damaged";
}

export interface HostPage extends PageReading {
  url: string;
  title: string;
}

/** A page read without showing it. */
export type ApartPage = { url: string; title: string; text: string } | { url: string; error: string };

export type PageMove = "down" | "up" | "top" | "end" | "back" | "forward";

export interface DesktopHost {
  /** 100 is the normal size. */
  size(): number;
  /** Moves to the closest size there is, and says which. */
  setSize(percent: number): number;
  modules(): HostModule[];
  install(id: string): Promise<void>;
  /** The data of the module stays in the vault. */
  uninstall(id: string): Promise<void>;
  /** What the open page of the browser shows, once it has loaded; null when there is none. */
  page(): Promise<HostPage | null>;
  /** The last reading of the page that is still open, with everything numbered in it so far. */
  seen(): HostPage | null;
  /** Up and down it answers with what is on screen; back and forward, with the whole other page. */
  move(to: PageMove): Promise<HostPage | null>;
  /** Goes to an address in the open browser, and reads it. */
  open(url: string): Promise<HostPage | null>;
  /** Reads several addresses at once, behind the open page. */
  apart(urls: string[]): Promise<ApartPage[]>;
  press(view: string, item: PageItem): Promise<void>;
  /** `send`: the button to press after writing, or the form itself. */
  fill(view: string, fields: PageField[], send?: PageItem | true): Promise<void>;
}
