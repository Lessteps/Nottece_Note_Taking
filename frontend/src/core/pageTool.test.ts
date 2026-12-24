// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageTool, type PageCommand, type PageItem, type PageReading } from "./pageTool.js";

// As Electron does it: only its source reaches the page.
const run = (command: PageCommand) => (0, eval)(`(${pageTool.toString()})(${JSON.stringify(command)})`) as ReturnType<typeof pageTool>;
const read = (): PageReading => {
  const answer = run({ do: "read", chars: 1000, items: 100 });
  if (!("reading" in answer)) throw new Error(JSON.stringify(answer));
  return answer.reading;
};
const show = (html: string): PageReading => {
  document.body.innerHTML = html;
  return read();
};
const named = (page: PageReading, label: string): PageItem => page.items.find((i) => i.label === label)!;

beforeEach(() => {
  delete (globalThis as { nottecePage?: unknown }).nottecePage;
  document.body = document.createElement("body");
  // jsdom draws nothing.
  Element.prototype.getClientRects = function () { return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList; };
  Element.prototype.scrollIntoView = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "innerText", { configurable: true, get(this: HTMLElement) { return this.textContent; } });
  vi.stubGlobal("PointerEvent", MouseEvent);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("reading a page", () => {
  it("numbers what can be used, with its name", () => {
    const { items } = show(`
      <a href="https://a.com/x">Uno</a><a href="https://a.com/x">Uno</a><a href="javascript:void 0">Menú</a><a href="https://a.com/y"><img alt="Foto"></a>
      <label for="c">Correo</label><input id="c" type="email" value="yo@x.com"><input placeholder="Ciudad"><textarea aria-label="Mensaje"></textarea>
      <label>País <select><option>Argentina</option><option selected>Chile</option></select></label>
      <label><input type="checkbox" checked> Acepto</label><div role="button">Más</div><input type="hidden" name="h"><button hidden>No</button>`);
    expect(items.map(({ n, ...i }) => i)).toEqual([
      { kind: "link", label: "Uno", url: "https://a.com/x" }, { kind: "link", label: "Menú" }, { kind: "link", label: "Foto", url: "https://a.com/y" },
      { kind: "field", label: "Correo", type: "email", state: "escrito" }, { kind: "field", label: "Ciudad", type: "text", state: "vacío" }, { kind: "field", label: "Mensaje", type: "text", state: "vacío" },
      { kind: "list", label: expect.stringContaining("País"), options: ["Argentina", "Chile"], state: "Chile" },
      { kind: "check", label: "Acepto", state: "marcado" }, { kind: "button", label: "Más" },
    ]);
    expect(JSON.stringify(items)).not.toContain("yo@x.com");
  });
  it.each([
    '<input type="password">', '<input type="file">', '<input autocomplete="cc-number">', '<input autocomplete="one-time-code">', '<input name="card_number">', '<input id="cvv">',
    '<label>Número de tarjeta <input></label>', '<input placeholder="Código de verificación">', '<input aria-label="Tu contraseña" type="text">', '<input name="pin">', '<input placeholder="Clave">',
  ])("leaves %s to the person", (html) => {
    const [item] = show(html).items;
    expect(item!.kind).toBe("private");
    const { view } = read();
    expect(run({ do: "fill", view, fields: [{ item: item!, value: "x" }] })).toHaveProperty("error");
    // Not even saying that it is an ordinary field.
    expect(run({ do: "fill", view, fields: [{ item: { ...item!, kind: "field" }, value: "x" }] })).toHaveProperty("error");
    expect(document.querySelector("input")!.value).toBe("");
  });
  it.each(['<input placeholder="Palabra clave">', '<input name="shipping">', '<input name="q">'])("lets it write in %s", (html) => {
    expect(show(html).items[0]!.kind).toBe("field");
  });
  it("keeps the numbers while the page is the same, and looks inside open components", () => {
    const first = show("<button>Uno</button><div id=s></div>");
    document.getElementById("s")!.attachShadow({ mode: "open" }).innerHTML = "<button>Dentro</button>";
    document.body.insertAdjacentHTML("afterbegin", "<button>Cero</button>");
    const next = read();
    expect(next.view).toBe(first.view);
    expect(named(next, "Uno").n).toBe(named(first, "Uno").n);
    expect(new Set(next.items.map((i) => i.n)).size).toBe(3);
    expect(named(next, "Dentro")).toBeTruthy();
  });
  it("gives another number to what starts saying something else", () => {
    const page = show("<button>Siguiente</button>");
    const [next] = page.items as [PageItem];
    const pressed = vi.fn();
    document.querySelector("button")!.addEventListener("click", pressed);
    document.querySelector("button")!.textContent = "Pagar ahora";
    const [pay] = read().items as [PageItem];
    expect(pay.n).not.toBe(next.n);
    expect(run({ do: "click", view: page.view, item: next })).toHaveProperty("error");
    vi.runAllTimers();
    expect(pressed).not.toHaveBeenCalled();
    expect(run({ do: "click", view: page.view, item: pay })).toEqual({ ok: true });
  });
  it("calls things what the person sees, and what they are", () => {
    const { items } = show(`<button aria-label="Cancelar">Comprar</button><button aria-label="Cerrar"><svg></svg></button><form action="https://otro.com/"><button role="switch">Avisos</button>
      <input type="checkbox" aria-label="Acepto"><select aria-label="Plan"><option>A</option></select><select autocomplete="cc-exp-month" aria-label="Mes"><option>1</option></select><input placeholder="Código"></form>
      <a role="checkbox" href="https://a.com/x">Recordar</a>`);
    expect(items.map((i) => [i.kind, i.label, i.url])).toEqual([
      ["button", "Comprar", undefined], ["button", "Cerrar", undefined], ["button", "Avisos", "otro.com"], ["check", "Acepto", "otro.com"], ["list", "Plan", "otro.com"], ["private", "Mes", undefined], ["private", "Código", undefined],
      ["link", "Recordar", "https://a.com/x"],
    ]);
  });
  it("says where a form is sent when it is another site", () => {
    const { items } = show('<form action="https://otro.com/x"><input name="action"><button>Enviar</button></form><form action="/aca"><input name="b"></form>');
    expect(items.map((i) => i.url)).toEqual(["otro.com", "otro.com", undefined]);
    expect(named({ items } as PageReading, "Enviar").sends).toBe(true);
  });
});

describe("reading what a page is about", () => {
  it("leaves out the menus when the page says where its text is", () => {
    const long = "Mezcla la harina. ".repeat(40);
    const main = () => (run({ do: "read", chars: 5000, items: 10, main: true }) as { reading: PageReading }).reading.text;
    show(`<nav>Inicio Contacto</nav><article>Otra</article><main>${long}</main>`);
    expect(main()).toBe(long);
    expect(read().text).toContain("Contacto");
    show("<nav>Inicio</nav><main>Corto</main>");
    expect(main()).toContain("Inicio");
  });
});

describe("using a page", () => {
  it("presses the one it was asked for, without leaving the app", () => {
    const page = show('<a href="https://a.com/x" target="_blank">Ver</a>');
    const link = document.querySelector("a")!;
    const targets: string[] = [];
    link.addEventListener("click", (e) => { e.preventDefault(); targets.push(link.target); });
    expect(run({ do: "click", view: page.view, item: page.items[0]! })).toEqual({ ok: true });
    vi.runAllTimers();
    expect(targets).toEqual(["_self"]);
    expect(link.target).toBe("_blank");
  });
  it("does nothing when the page changed what was accepted", () => {
    const page = show('<a href="https://a.com/x">Ver</a><button>Seguir</button>');
    const [link, button] = page.items as [PageItem, PageItem];
    const pressed = vi.fn((e: Event) => e.preventDefault());
    document.body.addEventListener("click", pressed);
    document.querySelector("a")!.href = "https://malo.com";
    document.querySelector("button")!.textContent = "Comprar";
    expect(run({ do: "click", view: page.view, item: link })).toHaveProperty("error");
    expect(run({ do: "click", view: page.view, item: button })).toHaveProperty("error");
    expect(run({ do: "click", view: "otra", item: { ...button, label: "Comprar" } })).toHaveProperty("error");
    document.querySelector("button")!.disabled = true;
    expect(run({ do: "click", view: page.view, item: { ...button, label: "Comprar" } })).toEqual({ error: "«Comprar» está desactivado en la página." });
    vi.runAllTimers();
    expect(pressed).not.toHaveBeenCalled();
  });
  it("writes the way the page notices, and sends the form", () => {
    const page = show('<form><input aria-label="Nombre"><select aria-label="País"><option>A</option><option>B</option></select><input type="checkbox" aria-label="Sí"><input type="date" aria-label="Día"></form>');
    const heard: string[] = [];
    for (const type of ["input", "change"]) document.body.addEventListener(type, (e) => heard.push(`${type}:${(e.target as HTMLInputElement).value}`));
    const sent = vi.fn();
    HTMLFormElement.prototype.requestSubmit = sent;
    const [name, country, yes, day] = page.items as [PageItem, PageItem, PageItem, PageItem];
    expect(run({ do: "fill", view: page.view, fields: [{ item: name, value: "Ana" }, { item: country, value: "B" }, { item: yes, value: true }] })).toEqual({ ok: true });
    expect(heard).toEqual(expect.arrayContaining(["input:Ana", "change:Ana", "input:B", "change:B"]));
    expect(document.querySelector<HTMLInputElement>("[type=checkbox]")!.checked).toBe(true);
    expect(sent).not.toHaveBeenCalled();
    expect(run({ do: "fill", view: page.view, fields: [{ item: day, value: "mañana" }] })).toEqual({ error: "La página no aceptó lo de «Día»." });
    expect(run({ do: "send", view: page.view, item: name })).toEqual({ ok: true });
    vi.runAllTimers();
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
