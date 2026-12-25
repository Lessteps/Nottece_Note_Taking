/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// What runs inside a web page for the chat: it reads the text, numbers the links, buttons and fields, and uses them.
//
// Electron sends the source of `pageTool` to a JavaScript world apart from the page's own, so the site can neither
// see that it is read nor change what is read. For that reason the function uses nothing from outside itself.
// A number always means the same element, saying the same, while the page is the same: when a button changes what it
// says it gets another number, so an old card can never press it. Another page has another `view`.

export type PageItemKind = "link" | "button" | "field" | "list" | "check" | "private";

export interface PageItem {
  n: number;
  kind: PageItemKind;
  label: string;
  /** Where a link goes, or the site a form is sent to when it is not this one. */
  url?: string;
  /** Type of a field: email, date… */
  type?: string;
  options?: string[];
  /** The chosen option, or whether something is written. What the person wrote is never said. */
  state?: string;
  /** It sends a form. */
  sends?: boolean;
}

export interface PageReading {
  view: string;
  text: string;
  items: PageItem[];
  /** How far down the page is, from 0 to 100. */
  at: number;
}

export interface PageField {
  item: PageItem;
  value: string | boolean;
}

export type PageCommand =
  /** `main`: only what the page is about, when it says which part that is. */
  | { do: "read"; chars: number; items: number; screen?: boolean; main?: boolean }
  | { do: "scroll"; to: "down" | "up" | "top" | "end" }
  | { do: "click"; view: string; item: PageItem }
  | { do: "fill"; view: string; fields: PageField[] }
  /** The form of that field, as if the person pressed Enter in it. */
  | { do: "send"; view: string; item: PageItem };

/** `error` is said to the person as it is. */
export type PageAnswer = { reading: PageReading } | { ok: true } | { error: string };

export function pageTool(command: PageCommand): PageAnswer {
  const CHANGED = "La página cambió desde que la leí. Pídeme que la mire otra vez.";
  const CLICKABLE = "a[href],button,input,select,textarea,summary,[onclick],[contenteditable=''],[contenteditable='true'],[role='button'],[role='link'],[role='menuitem'],[role='tab'],[role='option'],[role='checkbox'],[role='radio'],[role='switch'],[role='textbox'],[role='combobox']";
  // What only the person writes, whatever the field says it is.
  const PRIVATE_TYPE = /^(password|file)$/;
  const PRIVATE_USE = /password|one-time-code|^cc-|\bcc-/;
  const PRIVATE_NAME = /contrase|passw|passcode|(?<!palabras? )\bclave\b|\bpin\b|\botp\b|one.?time|\bcv[vc]2?\b|card.?(num|no\b)|cc.?num|n[uú]mero de (la )?tarjeta|c[oó]digo de (verificaci|seguridad|acceso)|(security|verification) code|\biban\b/i;

  interface Memory { view: string; count: number; numbers: WeakMap<Element, { n: number; as: string }>; elements: Map<number, WeakRef<Element>> }
  const world = globalThis as unknown as { nottecePage?: Memory };
  const memory = (world.nottecePage ??= {
    view: Math.random().toString(36).slice(2, 8).padEnd(6, "0"), count: 0, numbers: new WeakMap(), elements: new Map(),
  });

  const clean = (text: unknown, max: number): string => String(text ?? "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, max);
  const visible = (el: Element): boolean => {
    if (!el.getClientRects().length) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  const attr = (el: Element, name: string): string => el.getAttribute(name) ?? "";
  const byIds = (ids: string): string => ids.split(/\s+/).map((id) => (id && document.getElementById(id)?.textContent) || "").join(" ");
  const tagOf = (el: Element): string => el.tagName.toLowerCase();
  const typeOf = (el: Element): string => (tagOf(el) === "input" ? (el as HTMLInputElement).type : tagOf(el) === "button" ? (el as HTMLButtonElement).type : "");
  const formOf = (el: Element): HTMLFormElement | null => (el as HTMLInputElement).form ?? el.closest("form");

  const kindOf = (el: Element): PageItemKind => {
    const tag = tagOf(el);
    const type = typeOf(el);
    const role = attr(el, "role");
    if (tag === "input" && !/^(submit|button|image|reset|checkbox|radio)$/.test(type) || tag === "textarea" || (el as HTMLElement).isContentEditable || role === "textbox") {
      const labels = Array.from((el as HTMLInputElement).labels ?? [], (l) => l.textContent).join(" ");
      const named = [labels, attr(el, "name"), attr(el, "id"), attr(el, "aria-label"), attr(el, "placeholder"), byIds(attr(el, "aria-labelledby"))].join(" ").replace(/[_-]/g, " ");
      const alone = [labels, attr(el, "aria-label"), attr(el, "placeholder")].some((t) => /^c[oó]digo\W*$/i.test(t.trim()));
      return alone || PRIVATE_TYPE.test(type) || PRIVATE_USE.test(attr(el, "autocomplete")) || PRIVATE_NAME.test(named) ? "private" : "field";
    }
    if (tag === "select") return PRIVATE_USE.test(attr(el, "autocomplete")) ? "private" : "list";
    // Whatever it says it is, this goes somewhere or sends something.
    if (tag === "a" && el.hasAttribute("href")) return "link";
    if (/^(submit|image)$/.test(type) && formOf(el)) return "button";
    if (/^(checkbox|radio)$/.test(type) || /^(checkbox|radio|switch)$/.test(role)) return "check";
    return tag === "a" || role === "link" ? "link" : "button";
  };

  const labelOf = (el: Element, kind: PageItemKind): string => {
    const input = el as HTMLInputElement;
    const labels = Array.from(input.labels ?? [], (l) => l.textContent).join(" ");
    const button = tagOf(el) === "input" && kind === "button" ? input.value || input.alt || "Enviar" : "";
    const own = kind === "link" || kind === "button" || kind === "check" ? (el as HTMLElement).innerText || el.textContent : "";
    const image = el.querySelector("img[alt],svg title");
    // What the person sees goes before what the page says about itself.
    for (const text of [button, own, attr(el, "aria-label"), byIds(attr(el, "aria-labelledby")), labels, attr(el, "placeholder"), attr(el, "title"), image && (attr(image, "alt") || image.textContent), attr(el, "name")]) {
      const said = clean(text, 120);
      if (said) return said;
    }
    return "";
  };

  const siteOf = (address: string): string => {
    try {
      return new URL(address, document.baseURI).host;
    } catch {
      return "";
    }
  };

  const describe = (el: Element, n: number): PageItem => {
    const kind = kindOf(el);
    const item: PageItem = { n, kind, label: labelOf(el, kind) };
    if (kind === "link") {
      const href = (el as HTMLAnchorElement).href;
      if (typeof href === "string" && href && !/^javascript:/i.test(href)) item.url = href;
    }
    const form = formOf(el);
    if (/^(field|list|check)$/.test(kind) || (kind === "button" && /^(submit|image)$/.test(typeOf(el)) && form)) {
      if (kind === "button") item.sends = true;
      // `action` may be the name of one of its fields.
      const to = siteOf((kind === "button" && attr(el, "formaction")) || (form && attr(form, "action")) || document.baseURI);
      if (form && to && to !== location.host) item.url = to;
    }
    if (kind === "field") {
      item.type = typeOf(el) || "text";
      item.state = ((el as HTMLInputElement).value ?? el.textContent ?? "").trim() ? "escrito" : "vacío";
    } else if (kind === "list") {
      const list = el as HTMLSelectElement;
      item.options = Array.from(list.options, (o) => clean(o.text, 60)).slice(0, 60);
      item.state = clean(list.selectedOptions[0]?.text, 60);
    } else if (kind === "check") {
      item.state = (tagOf(el) === "input" ? (el as HTMLInputElement).checked : attr(el, "aria-checked") === "true") ? "marcado" : "sin marcar";
    }
    return item;
  };

  /** What a card shows of an element. If any of it changes, it is another one. */
  const says = (i: PageItem): string => JSON.stringify([i.kind, i.label, i.url, i.type, i.sends, i.options]);

  /** Also what is inside open web components. */
  const all = (root: Document | ShadowRoot, out: Element[] = []): Element[] => {
    for (const el of root.querySelectorAll("*")) {
      if (el.matches(CLICKABLE)) out.push(el);
      if (el.shadowRoot) all(el.shadowRoot, out);
    }
    return out;
  };

  const height = window.innerHeight || 600;
  const onScreen = (r: DOMRect): boolean => r.bottom > 0 && r.top < height && r.width > 0 && r.height > 0;

  /** What moves when the person scrolls: the page, or the box that takes most of it. */
  const scroller = (): Element => {
    const page = document.scrollingElement ?? document.documentElement;
    if (page.scrollHeight > page.clientHeight + 4) return page;
    let best = page;
    let size = 0;
    for (const el of document.querySelectorAll("main,div,section,ul,article,[role='main'],[role='feed']")) {
      if (el.scrollHeight <= el.clientHeight + 4 || !/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) continue;
      const area = el.clientWidth * el.clientHeight;
      if (area > size) [best, size] = [el, area];
    }
    return best;
  };

  const find = (view: string, item: PageItem): HTMLElement => {
    const el = view === memory.view ? memory.elements.get(item.n)?.deref() : undefined;
    if (!el?.isConnected || !visible(el)) throw new Error(CHANGED);
    // The person accepted this one, not another that took its place.
    const now = describe(el, item.n);
    if (says(now) !== says(item)) throw new Error(CHANGED);
    if ((el as HTMLInputElement).disabled || attr(el, "aria-disabled") === "true") throw new Error(`«${item.label}» está desactivado en la página.`);
    return el as HTMLElement;
  };

  const press = (el: HTMLElement): void => {
    el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
    // A page that opens windows would take the person out of the app.
    const link = el.closest("a");
    const target = link?.getAttribute("target");
    if (link && target) link.setAttribute("target", "_self");
    // After the answer: the click may take this page away before it is given.
    setTimeout(() => {
      const box = el.getBoundingClientRect();
      const at = { bubbles: true, cancelable: true, composed: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
      const pointer = { ...at, pointerId: 1, isPrimary: true, pointerType: "mouse" };
      el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
      el.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1 }));
      el.focus({ preventScroll: true });
      el.dispatchEvent(new PointerEvent("pointerup", pointer));
      el.dispatchEvent(new MouseEvent("mouseup", at));
      el.click();
      if (link && target) link.setAttribute("target", target);
    }, 0);
  };

  const told = (el: Element): void => {
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const write = ({ item, value }: PageField): void => {
    const el = find(command.do === "fill" ? command.view : "", item);
    const refused = new Error(`La página no aceptó lo de «${item.label}».`);
    el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
    if (item.kind === "check") {
      if ((describe(el, item.n).state === "marcado") !== (value === true)) el.click();
      if ((describe(el, item.n).state === "marcado") !== (value === true)) throw refused;
    } else if (item.kind === "list") {
      const list = el as HTMLSelectElement;
      const i = Array.from(list.options).findIndex((o) => clean(o.text, 60) === value);
      if (i < 0) throw refused;
      list.selectedIndex = i;
      told(list);
    } else if (item.kind === "field") {
      const text = String(value);
      el.focus({ preventScroll: true });
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        el.value = text;
        // A date or a number written another way is dropped by the page.
        if (text && !el.value) throw refused;
        told(el);
      } else {
        const range = document.createRange();
        range.selectNodeContents(el);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
        if (!document.execCommand("insertText", false, text)) throw refused;
      }
    } else throw new Error(`«${item.label}» lo tienes que escribir tú.`);
  };

  try {
    if (command.do === "scroll") {
      const box = scroller();
      const step = (box === document.scrollingElement ? height : box.clientHeight) * 0.85;
      const top = command.to === "top" ? 0 : command.to === "end" ? box.scrollHeight : box.scrollTop + (command.to === "down" ? step : -step);
      box.scrollTo({ top, behavior: "instant" as ScrollBehavior });
      return { ok: true };
    }
    if (command.do === "click") {
      if (command.item.kind === "private") return { error: `«${command.item.label}» lo tienes que escribir tú.` };
      press(find(command.view, command.item));
      return { ok: true };
    }
    if (command.do === "fill") {
      // All of them are looked for before the first one is written.
      for (const f of command.fields) find(command.view, f.item);
      command.fields.forEach(write);
      return { ok: true };
    }
    if (command.do === "send") {
      const el = find(command.view, command.item);
      const form = formOf(el);
      setTimeout(() => {
        if (form) return form.requestSubmit();
        for (const type of ["keydown", "keypress", "keyup"]) el.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true } as KeyboardEventInit));
      }, 0);
      return { ok: true };
    }

    const items: PageItem[] = [];
    const known = new Set<string>();
    for (const el of all(document)) {
      if (items.length >= command.items) break;
      if ((el as HTMLInputElement).type === "hidden" || !visible(el)) continue;
      if (command.screen && !onScreen(el.getBoundingClientRect())) continue;
      const item = describe(el, 0);
      if (!item.label && !item.url && !/^(field|list|private)$/.test(item.kind)) continue;
      // The picture and the title of a result are usually two links to the same place.
      const same = item.kind === "link" ? `${item.label}\n${item.url}` : "";
      if (same && known.has(same)) continue;
      known.add(same);
      const as = says(item);
      const before = memory.numbers.get(el);
      item.n = before?.as === as ? before.n : ++memory.count;
      memory.numbers.set(el, { n: item.n, as });
      memory.elements.set(item.n, new WeakRef(el));
      items.push(item);
    }

    let text = "";
    if (!command.screen) {
      const about = command.main ? Array.from(document.querySelectorAll<HTMLElement>("main,[role=main],article"), (el) => el.innerText ?? "").reduce((a, b) => (b.length > a.length ? b : a), "") : "";
      text = about.trim().length > 400 ? about : document.body?.innerText ?? "";
    }
    else if (document.body) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let parent: Element | null = null;
      while (walker.nextNode() && text.length < command.chars) {
        const node = walker.currentNode;
        const said = clean(node.textContent, 4000);
        if (!said || !node.parentElement || /^(script|style|noscript|template)$/i.test(node.parentElement.tagName)) continue;
        range.selectNodeContents(node);
        if (!Array.from(range.getClientRects()).some(onScreen) || !visible(node.parentElement)) continue;
        const block = node.parentElement.closest("p,div,li,h1,h2,h3,h4,h5,h6,td,th,section,article,button,label");
        text += (text ? (block === parent ? " " : "\n") : "") + said;
        parent = block;
      }
    }
    const box = scroller();
    const room = box.scrollHeight - box.clientHeight;
    return { reading: { view: memory.view, text: text.slice(0, command.chars), items, at: room > 4 ? Math.min(100, Math.round((100 * box.scrollTop) / room)) : 100 } };
  } catch (e) {
    return { error: e instanceof Error ? e.message : CHANGED };
  }
}
