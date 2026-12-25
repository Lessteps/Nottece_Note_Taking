// The part of the chat's actions that only this process can do. See src/core/desktopHost.ts.

import { declineModules } from "../src/api/moduleSuggestions";
import type { DesktopHost } from "../src/core/desktopHost";
import { ApiError } from "../src/core/errors";
import { levelFor, zoomPercent } from "../src/core/zoomLevel";
import { isOfficialModuleId, OFFICIAL_MODULES } from "../src/lib/moduleCatalog";
import { browserManager } from "./browserManager";
import { officialDeliveries } from "./exerciseDelivery";
import { applyZoomLevel, getCurrentZoomLevel } from "./zoom";

function deliveryOf(id: string) {
  if (!isOfficialModuleId(id)) throw new ApiError("Ese módulo no existe.");
  return officialDeliveries[id];
}

export const desktopHost: DesktopHost = {
  size: () => zoomPercent(getCurrentZoomLevel()),
  setSize(percent) {
    applyZoomLevel(levelFor(percent));
    return zoomPercent(getCurrentZoomLevel());
  },
  modules: () => OFFICIAL_MODULES.map(({ id, name }) => ({ id, name, status: officialDeliveries[id].status()?.status ?? "included" })),
  async install(id) {
    await deliveryOf(id).download();
  },
  async uninstall(id) {
    await deliveryOf(id).change("uninstall", null);
    if (isOfficialModuleId(id)) declineModules([id]); // removing it is an answer: do not offer it again
  },
  page: () => browserManager.readPage(),
  seen: () => browserManager.seenPage(),
  move: (to) => browserManager.movePage(to),
  open: (url) => browserManager.openPage(url),
  apart: (urls) => browserManager.readApart(urls),
  press: (view, item) => browserManager.pressInPage(view, item),
  fill: (view, fields, send) => browserManager.fillPage(view, fields, send),
};
