// The browser, for the chat. It proposes pages; none is opened until the person accepts its whole address, because
// an address can carry data out. Looking at the page that is already open asks nothing to the network.

import { ApiError } from "../../core/errors.js";
import { answer, block, lines, listed, numberOf, objectOf, pick, requiredText, says, textOf, unknownAction, type AssistantSkill } from "../../core/assistantSkill.js";
import { hostOf, normalizeUrl, SEARCH_URL, WebStore } from "../../core/webStore.js";
import { LAYOUT } from "../../core/vaultFormat.js";
import type { AppState } from "../appState.js";
import { webApi } from "../modules/web.js";

/** Longer ones cannot be read in a card. */
const MAX_URL = 600;
const PART = 14_000;

export function webSkill(app: AppState): AssistantSkill {
  const api = webApi(app);
  const store = (): WebStore => new WebStore(app.root);

  const addressOf = (value: unknown): string => {
    const wanted = requiredText(value, "Falta la dirección.", MAX_URL + 1);
    let url: URL;
    try {
      url = new URL(normalizeUrl(wanted));
    } catch {
      throw new ApiError("Esa dirección no es válida.");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new ApiError("Solo se abren páginas http o https.");
    if (url.username || url.password) throw new ApiError("La dirección lleva un usuario o una contraseña: no se abre.");
    if (url.href.length > MAX_URL) throw new ApiError("La dirección es demasiado larga para revisarla.");
    const [allowed, reason] = store().restrictions().check(url.href, store().usage(new Date()));
    if (!allowed) throw new ApiError(reason);
    return url.href;
  };

  return {
    id: "web",
    name: "Navegador",
    sees: "El texto de la página que tengas abierta y tus marcadores.",
    fence: "web-action",
    writes: [LAYOUT.web_bookmarks],
    context() {
      const list = store().bookmarks();
      return list.length ? `Marcadores: ${list.slice(0, 20).map((b) => `${b.title} (${b.url})`).join("; ")}${list.length > 20 ? ` y ${list.length - 20} más` : ""}.` : "No hay marcadores.";
    },
    asks: [
      "Leer la página que tiene abierta en el navegador (si es larga, \"part\" es la parte):",
      block("web-consulta", { page: "open", part: 1 }),
      "Buscar en sus marcadores:",
      block("web-consulta", { bookmarks: "recetas" }),
    ].join("\n"),
    async ask(q) {
      if (q.page === undefined) return listed("Marcadores", store().bookmarks().filter((b) => says(q.bookmarks, b.title, b.url, b.folder)).map((b) => `${b.title}: ${b.url}`)) || "No hay marcadores así.";
      const page = await app.host?.page();
      if (!page) return "No hay ninguna página abierta en el navegador.";
      const parts = Math.max(1, Math.ceil(page.text.length / PART));
      const part = numberOf(q.part, "La parte", { min: 1, max: parts }) || 1;
      return answer(`${page.title || "Sin título"} · ${page.url}${parts > 1 ? ` (parte ${part} de ${parts})` : ""}`, page.text.slice((part - 1) * PART, part * PART) || "La página no tiene texto.");
    },
    guide: [
      "Abrir una página o una búsqueda en el navegador de la app. No puedes ver lo que hay hasta que el usuario la abra; cuando te lo pida, léela con una consulta. No inventes direcciones: si no la sabes, busca:",
      block("web-action", { action: "open_page", url: "https://es.wikipedia.org/wiki/Pan" }),
      block("web-action", { action: "search", text: "receta de pan casero" }),
      "Guardar un marcador, o quitarlo si lo pide:",
      block("web-action", { action: "add_bookmark", title: "Pan", url: "https://es.wikipedia.org/wiki/Pan" }),
      block("web-action", { action: "remove_bookmark", bookmark: "título exacto" }),
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "open_page": {
          const url = addressOf(p.url);
          return { title: "Abrir página", lines: lines(["Sitio", hostOf(url)], ["Dirección", url]), open: { url } };
        }
        case "search": {
          const text = requiredText(p.text ?? p.query, "Falta qué buscar.", 200);
          const url = addressOf(SEARCH_URL.replace("{q}", encodeURIComponent(text)));
          return { title: "Buscar en internet", lines: lines(["Buscar", text], ["En", hostOf(url)]), open: { url } };
        }
        case "add_bookmark": {
          const b = objectOf(p.bookmark, p);
          const url = addressOf(b.url);
          const title = textOf(b.title) || hostOf(url);
          if (store().isBookmarked(url)) throw new ApiError("Esa página ya está en tus marcadores.");
          return { title: "Guardar marcador", lines: lines(["Título", title], ["Dirección", url]), run: () => void api.web_bookmark_add(title, url) };
        }
        case "remove_bookmark": {
          const b = pick(store().bookmarks().map((x) => ({ id: x.url, name: x.title })), textOf(p.bookmark) || p.url, "marcador");
          return { title: "Quitar marcador", danger: true, lines: lines(["Título", b.name], ["Dirección", b.id]), run: () => void api.web_bookmark_remove(b.id) };
        }
        default: return unknownAction(p.action);
      }
    },
  };
}
