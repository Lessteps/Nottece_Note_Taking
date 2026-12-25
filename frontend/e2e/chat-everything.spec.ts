// The chat with a provider that answers by itself: it looks things up, reads notes and pages, and handles the app.
import { test, expect } from "@playwright/test";
import { _electron as electron, type Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { sandboxEnv } from "./helpers";

const delivery = process.env.NV_EXERCISE_DELIVERY_DIR;
const block = (fence: string, body: unknown) => `\`\`\`${fence}\n${JSON.stringify(body)}\n\`\`\``;
const invoke = (page: Page, method: string, ...args: unknown[]) =>
  page.evaluate(([m, a]) => (window as unknown as { nv: { invoke(m: string, a: unknown[]): Promise<unknown> } }).nv.invoke(m as string, a as unknown[]), [method, args] as const);

/** The number the app gave to an element of the page. */
const numberOf = (found: string, line: RegExp): number => Number(/\[(\d+)\]/.exec(found.split("\n").find((l) => line.test(l)) ?? "")?.[1]);
/** Goes from page to page like a model would: with only what the app shows it. */
function browse(found: string): string {
  const view = /view: (\w+)/.exec(found)?.[1];
  const act = (body: object): string => block("web-action", { view, ...body });
  const at = / · http:\/\/[^/]+(\/\w+)/.exec(found)?.[1];
  switch (at) {
    case "/buscar": return `Busco.\n\n${act({ action: "fill", fields: [{ item: numberOf(found, /campo «Qué buscas»/), value: "pan de campo" }], send: true })}`;
    case "/resultados": return `Entro al primero.\n\n${act({ action: "click", item: numberOf(found, /enlace «Pan de campo» → .*receta/) })}`;
    case "/receta": {
      const fields = [{ item: numberOf(found, /campo «Nombre»/), value: "Ana" }, { item: numberOf(found, /lista «País»/), value: "Chile" }, { item: numberOf(found, /casilla «Avisarme»/), value: true }];
      return `Lleva 3 días.\n\n${act({ action: "fill", fields, send: numberOf(found, /botón «Suscribirme»/) })}`;
    }
    case "/gracias": return `Listo: ${/Gracias, [^\n]*/.exec(found)?.[0]}`;
    case "/entrar": return /campo privado «Contraseña»: solo lo escribe el usuario/.test(found) ? "Escribe tú la contraseña." : "?";
    default: return "No veo la página.";
  }
}
/** The links of the results, which the model remembers from one reading to the next. */
let links: number[] = [];
/** With permission for the whole task: it reads two results at once, enters the best one and answers. */
function compare(found: string): string {
  const view = /view: (\w+)/.exec(found)?.[1];
  const look = (enter: number[]): string => block("web-consulta", { view, enter });
  if (/ · https:\/\/duckduckgo\.com/.test(found)) return look((links = ["Pan uno", "Pan dos", "Pan tres", "Pan cuatro"].map((name) => numberOf(found, new RegExp(`enlace «${name}»`)))));
  // The last two lead to the person's own network, one by its name and the other once it is open.
  if (found.includes("Tarda 24 horas") && found.includes("Tarda 3 horas")) return found.match(/no se abre sola/g)?.length === 2 ? look([links[1]!]) : "Entró en la red de casa.";
  if (found.includes("Tarda 3 horas")) return look([numberOf(found, /enlace «Más»/)]);
  if (found.includes("no se abre sola")) return "Gana el segundo: 3 horas.";
  return "No veo los resultados.";
}
/** The internet of the test: Google asks whether it is a robot, and a picture of each page never arrives. */
const WEB = {
  "www.google.com/search": `<title>Un momento</title><script>location.href = "https://www.google.com/sorry/index?continue=" + encodeURIComponent(location.href)</script>`,
  "www.google.com/sorry/index": "<title>Robot</title><p>Demuestra que no eres un robot</p>",
  "duckduckgo.com/": `<title>Pato</title><p>${"Recetas de pan en casa. ".repeat(12)}</p><a href="https://pan-uno.com/receta">Pan uno</a><a href="https://pan-dos.com/receta">Pan dos</a><a href="http://casa.com:PUERTO/router">Pan tres</a><a href="https://pan-cuatro.com/receta">Pan cuatro</a><img src="https://pan-uno.com/nunca">`,
  "pan-uno.com/receta": '<title>Pan uno</title><nav>Menú</nav><main>Tarda 24 horas</main><script>alert("hola"); window.open("https://pan-dos.com/receta")</script>',
  "pan-cuatro.com/receta": '<title>Pan cuatro</title><script>location.href = "http://127.0.0.1:PUERTO/router"</script>',
  "pan-dos.com/receta": '<title>Pan dos</title><p>Tarda 3 horas</p><a href="https://pan-cuatro.com/receta">Más</a><img src="https://pan-uno.com/nunca">',
};
const SITE: Record<string, (q: URLSearchParams) => string> = {
  "/buscar": () => '<title>Buscador</title><form action="/resultados"><input name="q" placeholder="Qué buscas"></form>',
  "/resultados": (q) => `<title>Resultados</title><h1>${q.get("q") === "pan de campo" ? "Resultados de pan de campo" : "Nada"}</h1><a target="_blank" href="/receta">Pan de campo</a><a href="/otra">Otra cosa</a>`,
  // Its button wakes up when the page notices the text, as many do.
  "/receta": () => `<title>Receta</title><p>Masa madre de 3 días</p><div style="height:3000px"></div><p>Paso final: hornear</p>
    <form action="/gracias"><label>Nombre <input name="n"></label><select name="p" aria-label="País"><option>Argentina</option><option>Chile</option></select>
    <label><input type="checkbox" name="a"> Avisarme</label><button disabled>Suscribirme</button></form>
    <script>document.querySelector("[name=n]").addEventListener("input", (e) => setTimeout(() => { document.querySelector("button").disabled = !e.target.value; }, 50));</script>`,
  "/gracias": (q) => `<title>Gracias</title><p>Gracias, ${q.get("n")} de ${q.get("p")}${q.get("a") ? " con avisos" : ""}</p>`,
  "/entrar": () => '<title>Entrar</title><form action="/gracias"><input type="password" name="clave" placeholder="Contraseña"><button>Entrar</button></form>',
  "/otra": () => "<title>Otra</title>",
  "/router": () => "<title>Router</title>",
};

let server: Server;
let origin = "";
const visited: string[] = [];
/** What each question gets; the second one is the answer to what it looked up. */
const says: Record<string, (found: string) => string> = {
  "¿Cuánto gasté en marzo de 2025?": (found) => (found ? `Gastaste ${/gastos ([$\d., ]+\d)/.exec(found)?.[1]} en marzo.` : `Lo miro.\n\n${block("finance-consulta", { from: "2025-03-01", to: "2025-03-31" })}`),
  "¿Qué lleva mi pan?": (found) => (found ? `Lleva ${/Harina[^.\n]*/.exec(found)?.[0]}.` : block("notas-consulta", { text: "harina" })),
  "Pon el tema claro": () => `Te lo propongo.\n\n${block("app-action", { action: "change_settings", changes: { theme: "claro", size: 120 } })}`,
  "Instala Finanzas": () => block("app-action", { action: "install_module", module: "finanzas" }),
  "Quita Finanzas": () => block("app-action", { action: "uninstall_module", module: "finanzas" }),
  "Busca una receta": () => block("web-action", { action: "open_page", url: `${origin}/buscar` }),
  "Listo, ya está en el navegador": (found) => (/duckduckgo|pan-uno|pan-dos|no se abre sola/.test(found) ? compare(found) : browse(found)),
  "Compara dos recetas": () => `Lo miro.\n\n${block("web-action", { action: "browse", search: "receta de pan" })}`,
  "Busca otra sin permiso": (found) => (found ? (/No tienes permiso para navegar solo/.test(found) ? "Necesito permiso." : "Busqué igual.") : block("web-consulta", { search: "otra" })),
  // Scrolling shows only what is on screen.
  "Baja hasta el final": (found) => (found ? (found.includes("Paso final") && !found.includes("Masa madre") ? "Dice cómo terminar." : "No llegué.") : block("web-consulta", { move: "final" })),
  "Vuelve a la receta": (found) => (found ? (found.includes("Masa madre de 3 días") ? "Volví a la receta." : "No volví.") : block("web-consulta", { move: "atrás" })),
  "Entra a mi cuenta": () => block("web-action", { action: "open_page", url: `${origin}/entrar` }),
  "Borra la nota del pan": () => block("notas-action", { action: "delete_note", path: "Pan.md" }),
};

test.beforeAll(async () => {
  server = createServer((q, r) => {
    let body = "";
    q.on("data", (c) => (body += c));
    q.on("end", () => {
      const at = new URL(q.url!, origin);
      visited.push(at.pathname);
      const html = SITE[at.pathname];
      if (html) {
        r.setHeader("content-type", "text/html; charset=utf-8");
        return r.end(html(at.searchParams));
      }
      if (!q.url!.includes("chat")) {
        r.setHeader("content-type", "application/json");
        return r.end(JSON.stringify({ data: [{ id: "falso" }], models: [] }));
      }
      const { stream, messages } = JSON.parse(body) as { stream?: boolean; messages: { role: string; content: string }[] };
      const users = messages.filter((m) => m.role === "user").map((m) => m.content);
      const last = users.at(-1)!;
      const found = last.includes("RESULTADO DE TUS CONSULTAS") ? last : "";
      const asked = users.filter((m) => !m.includes("RESULTADO DE TUS CONSULTAS")).at(-1)!;
      const key = Object.keys(says).find((k) => asked.includes(k));
      const content = stream ? (key ? says[key]!(found) : "?") : "Título";
      if (!stream) {
        r.setHeader("content-type", "application/json");
        return r.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }));
      }
      r.setHeader("content-type", "text/event-stream");
      r.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => { server.close(); });

test("busca en cualquier fecha y en las notas, cambia ajustes, instala un módulo y lee la página abierta", async () => {
  test.setTimeout(100_000);
  const env = sandboxEnv();
  mkdirSync(join(env.NV_E2E_HOME, ".notevault"), { recursive: true });
  mkdirSync(join(env.NV_E2E_HOME, "NoteVault"), { recursive: true });
  writeFileSync(join(env.NV_E2E_HOME, "NoteVault", "Pan.md"), "# Pan\n\nHarina de centeno y agua.\n");
  writeFileSync(join(env.NV_E2E_HOME, ".notevault", "settings.json"), JSON.stringify({ theme: "dark", ai: { provider: "ollama", base_url: `${origin}/v1`, model: "falso" } }));
  const app = await electron.launch({
    args: [...(delivery ? ["-r", resolve("e2e/fake-releases.cjs"), delivery] : ["."]), "--no-sandbox", "--disable-gpu"],
    env: { ...env, ...(delivery ? { NV_E2E_RELEASES: resolve(delivery, "modules") } : {}) },
  });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tareas", exact: true }).click();
    await page.getByRole("button", { name: "Asistente IA", exact: true }).click();
    const chat = page.getByRole("complementary", { name: "Asistente", exact: true });
    const say = async (text: string) => {
      await chat.getByRole("textbox").fill(text);
      await chat.getByRole("textbox").press("Enter");
    };
    const card = () => chat.getByTestId("action-card").last();

    // It says what it would read before being allowed to.
    await expect(chat.getByTestId("chat-access")).toContainText("Notas: el contenido de cualquier nota");
    await say("¿Qué lleva mi pan?");
    await expect(chat.getByText("Lleva undefined.")).toBeVisible(); // nothing reached it
    await chat.getByTestId("chat-access").getByRole("button", { name: "Permitir todo" }).click();
    await expect(chat.getByTestId("chat-access")).toHaveCount(0);
    await say("¿Qué lleva mi pan?");
    await expect(chat.getByText("Lleva Harina de centeno y agua.")).toBeVisible();
    await expect(chat.getByTestId("lookups").last()).toBeVisible();

    await say("Pon el tema claro");
    await expect(card()).toContainText("oscuro → claro");
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-theme", "dark");
    await card().getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(root).toHaveAttribute("data-theme", "light");
    expect(await invoke(page, "zoom_percent")).toBe(120);
    await card().getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(root).toHaveAttribute("data-theme", "dark");
    expect(await invoke(page, "zoom_percent")).toBe(100);

    if (delivery) {
      await say("Instala Finanzas");
      await card().getByRole("button", { name: "Aplicar", exact: true }).click();
      await expect(card()).toHaveAttribute("data-state", "applied", { timeout: 20_000 });
      await expect(page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Finanzas", exact: true })).toBeVisible();
      await chat.getByTestId("chat-access").getByRole("button", { name: "Permitir", exact: true }).click();
      await expect(chat.getByTestId("chat-access")).toHaveCount(0);
    }
    await invoke(page, "fin_add", "2025-03-04", { type: "gasto", amount_cents: 12345, what: "Súper" });
    await say("¿Cuánto gasté en marzo de 2025?");
    await expect(chat.getByText(/Gastaste \$ ?123\.45 en marzo\./)).toBeVisible();
    await expect(chat).not.toContainText("finance-consulta");
    if (delivery) {
      await say("Quita Finanzas");
      await expect(card()).toContainText("Se conservan");
      await card().getByRole("button", { name: "Aplicar", exact: true }).click();
      await expect(page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Finanzas", exact: true })).toHaveCount(0);
      await card().getByRole("button", { name: "Deshacer", exact: true }).click();
      await expect(card()).toHaveAttribute("data-state", "undone", { timeout: 20_000 });
      expect(JSON.stringify(await invoke(page, "fin_range", "2025-03-04", "2025-03-04"))).toContain("Súper");
    }

    await say("Borra la nota del pan");
    await card().getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(card()).toHaveAttribute("data-state", "applied");
    await expect(invoke(page, "read_note", "Pan.md")).rejects.toThrow();
    await card().getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(card()).toHaveAttribute("data-state", "undone");
    expect(JSON.stringify(await invoke(page, "read_note", "Pan.md"))).toContain("centeno");

    // A permission taken away stops the card that was waiting, and giving it back wakes it up.
    await say("Pon el tema claro");
    await expect(card()).toHaveAttribute("data-state", "ready");
    const allow = async (level: string) => {
      await page.keyboard.press("Control+,");
      const settings = page.getByRole("dialog", { name: "Configuración", exact: true });
      await settings.getByRole("button", { name: "Inteligencia artificial", exact: true }).click();
      await settings.getByRole("button", { name: "Permisos", exact: true }).click();
      await settings.getByRole("group", { name: "Ajustes y módulos", exact: true }).getByRole("button", { name: level, exact: true }).click();
      await expect(settings.getByRole("group", { name: "Ajustes y módulos", exact: true }).locator('[aria-pressed="true"]')).toHaveText(level);
      await page.keyboard.press("Escape");
      await expect(settings).toHaveCount(0);
    };
    await allow("Solo ver");
    await expect(card()).toHaveAttribute("data-state", "blocked");
    await expect(card()).toContainText("no tiene permiso para proponer cambios en Ajustes y módulos");
    await allow("Ver y proponer");
    await card().getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(root).toHaveAttribute("data-theme", "light");
  } finally {
    await app.close();
  }
});

test("usa el navegador paso a paso: busca, entra, rellena, envía, vuelve atrás y baja", async () => {
  test.setTimeout(100_000);
  const env = sandboxEnv();
  mkdirSync(join(env.NV_E2E_HOME, ".notevault"), { recursive: true });
  writeFileSync(join(env.NV_E2E_HOME, ".notevault", "settings.json"), JSON.stringify({ ai: { provider: "ollama", base_url: `${origin}/v1`, model: "falso" }, chat_access: { web: true } }));
  const app = await electron.launch({
    args: [...(delivery ? ["-r", resolve("e2e/fake-releases.cjs"), delivery] : ["."]), "--no-sandbox", "--disable-gpu"],
    env: { ...env, ...(delivery ? { NV_E2E_RELEASES: resolve(delivery, "modules") } : {}) },
  });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tareas", exact: true }).click();
    await page.getByRole("button", { name: "Asistente IA", exact: true }).click();
    const chat = page.getByRole("complementary", { name: "Asistente", exact: true });
    const say = async (text: string) => {
      await chat.getByRole("textbox").fill(text);
      await chat.getByRole("textbox").press("Enter");
    };
    const card = () => chat.getByTestId("action-card").last();
    const title = async () => ((await invoke(page, "browser_state")) as { title: string }).title;
    const wait = { timeout: 20_000 };

    await say("Busca una receta");
    await expect(card()).toContainText(`${origin}/buscar`);
    await card().getByRole("button", { name: "Abrir", exact: true }).click();
    // From here on it goes on by itself: only the cards are accepted.
    await expect(card()).toContainText("Rellenar y enviar", wait);
    await expect(card()).toContainText("pan de campo");
    await page.screenshot({ path: test.info().outputPath("fill-card.png") });
    await card().getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(card()).toContainText(`${origin}/receta`, wait);
    expect(await title()).toBe("Resultados");
    await card().getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(card()).toContainText("Suscribirme", wait);
    expect(await title()).toBe("Receta");
    await page.screenshot({ path: test.info().outputPath("form-card.png") });
    await card().getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(chat.getByText("Listo: Gracias, Ana de Chile con avisos")).toBeVisible(wait);
    await expect(card()).toHaveAttribute("data-state", "applied");
    await expect(card().getByRole("button", { name: "Deshacer", exact: true })).toHaveCount(0);

    await say("Vuelve a la receta");
    await expect(chat.getByText("Volví a la receta.")).toBeVisible(wait);
    expect(await title()).toBe("Receta");
    await say("Baja hasta el final");
    await expect(chat.getByText("Dice cómo terminar.")).toBeVisible(wait);
    await page.screenshot({ path: test.info().outputPath("bottom.png") });

    await say("Entra a mi cuenta");
    await card().getByRole("button", { name: "Abrir", exact: true }).click();
    await expect(chat.getByText("Escribe tú la contraseña.")).toBeVisible(wait);
    // The same address again, after leaving it.
    await invoke(page, "browser_navigate", `${origin}/otra`);
    await expect.poll(title).toBe("Otra");
    await say("Entra a mi cuenta");
    await card().getByRole("button", { name: "Abrir", exact: true }).click();
    await expect(chat.getByText("Escribe tú la contraseña.")).toHaveCount(2, wait);
    expect(await title()).toBe("Entrar");
  } finally {
    await app.close();
  }
});

test("navega solo con un permiso: busca, lee dos resultados a la vez, entra y contesta", async () => {
  test.setTimeout(90_000);
  const env = sandboxEnv();
  mkdirSync(join(env.NV_E2E_HOME, ".notevault"), { recursive: true });
  writeFileSync(join(env.NV_E2E_HOME, ".notevault", "settings.json"), JSON.stringify({ ai: { provider: "ollama", base_url: `${origin}/v1`, model: "falso" }, chat_access: { web: true } }));
  const app = await electron.launch({
    args: [...(delivery ? ["-r", resolve("e2e/fake-releases.cjs"), delivery] : ["."]), "--no-sandbox", "--disable-gpu",
      // One name of the internet leads home; the rest of them do not exist.
      "--host-resolver-rules=MAP casa.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
    env: { ...env, ...(delivery ? { NV_E2E_RELEASES: resolve(delivery, "modules") } : {}) },
  });
  try {
    const page = await app.firstWindow();
    // Nothing reaches the network.
    await app.evaluate(({ session }, web: Record<string, string>) => {
      const asked: string[] = ((globalThis as unknown as { asked: string[] }).asked = []);
      session.fromPartition("persist:nvweb").protocol.handle("https", (request) => {
        const { host, pathname } = new URL(request.url);
        asked.push(request.url);
        if (pathname === "/nunca") return new Promise<Response>(() => undefined);
        const html = web[host + pathname];
        return new Response(html ?? "", { status: html ? 200 : 404, headers: { "content-type": "text/html; charset=utf-8" } });
      });
    }, Object.fromEntries(Object.entries(WEB).map(([at, html]) => [at, html.replaceAll("PUERTO", new URL(origin).port)])));
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.getByRole("navigation", { name: "Módulos", exact: true }).getByRole("button", { name: "Tareas", exact: true }).click();
    await page.getByRole("button", { name: "Asistente IA", exact: true }).click();
    const chat = page.getByRole("complementary", { name: "Asistente", exact: true });
    const say = async (text: string) => {
      await chat.getByRole("textbox").fill(text);
      await chat.getByRole("textbox").press("Enter");
    };

    await say("Compara dos recetas");
    const card = chat.getByTestId("action-card");
    await expect(card).toContainText("Navegar solo");
    await expect(card).toContainText("receta de pan");
    await page.screenshot({ path: test.info().outputPath("alone-card.png") });
    await card.getByRole("button", { name: "Permitir", exact: true }).click();
    // Waiting for the pictures would take 15 s a page.
    await expect(chat.getByText("Gana el segundo: 3 horas.")).toBeVisible({ timeout: 25_000 });
    await expect(card).toHaveCount(1);
    await expect(chat.getByText("lee 4 resultados")).toBeVisible();
    expect(visited).not.toContain("/router");
    await page.screenshot({ path: test.info().outputPath("alone-done.png") });
    const asked = await app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
    expect(asked).toContain("https://www.google.com/search?q=receta+de+pan");
    expect(asked).toContain("https://duckduckgo.com/?q=receta+de+pan");
    // The pages read apart are gone, and their pop-ups opened nothing.
    expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => /pan-uno/.test(w.getURL())).length)).toBe(0);

    // The permission was for that task.
    await say("Busca otra sin permiso");
    await expect(chat.getByText("Necesito permiso.")).toBeVisible({ timeout: 20_000 });
  } finally {
    await app.close();
  }
});
