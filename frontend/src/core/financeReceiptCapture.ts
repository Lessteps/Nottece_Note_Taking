// Ephemeral local-LAN HTTP server for capturing a receipt photo from a phone via QR code.
// Bound on-demand to 0.0.0.0:0 with a 192-bit one-time token, 5-minute TTL, 10 MB cap,
// and image magic-byte validation. Shuts down immediately on receive, stop, TTL, or exit.

import * as crypto from "node:crypto";
import * as http from "node:http";
import * as os from "node:os";
import { detectPdfMagic } from "./financePdf.js";
import { renderQrSvg } from "./financeQr.js";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const DEFAULT_TTL_MS = 5 * 60_000;
const CLOSE_AFTER_UPLOAD_MS = 1_500;

export interface CaptureSessionInfo {
  sessionId: string;
  url: string;
  host: string;
  port: number;
  expiresAt: number;
  qrSvg: string;
}

export interface CapturePollResult {
  status: "waiting" | "received" | "expired";
  dataUrl?: string;
  filename?: string;
  expiresAt?: number;
}

interface ActiveSession {
  sessionId: string;
  tokenBuf: Buffer;
  expiresAt: number;
  status: "waiting" | "received";
  dataUrl?: string;
  filename?: string;
  timer: ReturnType<typeof setTimeout>;
  closeTimer?: ReturnType<typeof setTimeout>;
}

export function detectLanIpv4(): string {
  const nets = os.networkInterfaces();
  let fallback = "127.0.0.1";
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(addr.address)) {
        if (!/docker|veth|br-|virbr|tun|tap/i.test(name)) {
          return addr.address;
        }
        fallback = addr.address;
      } else if (fallback === "127.0.0.1") {
        fallback = addr.address;
      }
    }
  }
  return fallback;
}

export function detectImageMagic(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: "image/png", ext: ".png" };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: ".jpg" };
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mime: "image/webp", ext: ".webp" };
  }
  return null;
}

export function detectReceiptFileMagic(
  buf: Buffer,
): { mime: string; ext: string; kind: "image" | "pdf" } | null {
  const img = detectImageMagic(buf);
  if (img) return { ...img, kind: "image" };
  if (detectPdfMagic(buf)) {
    return { mime: "application/pdf", ext: ".pdf", kind: "pdf" };
  }
  return null;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function mobileCaptureHtml(uploadPath: string): string {
  const safeAction = escapeHtmlAttr(uploadPath);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<title>Enviar factura · NoteVault</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f1117;color:#e5e7eb;font-family:system-ui,-apple-system,sans-serif;padding:20px;box-sizing:border-box}
  .card{width:100%;max-width:400px;background:#171a24;border:1px solid #2b3042;border-radius:16px;padding:24px;text-align:center;box-shadow:0 20px 40px rgba(0,0,0,.4)}
  h1{margin:0 0 8px;font-size:19px}
  p{margin:0 0 18px;font-size:13.5px;color:#9ca3af;line-height:1.4}
  .pick{display:block;width:100%;padding:14px;border-radius:12px;background:#6366f1;color:#fff;font-weight:600;font-size:15px;cursor:pointer;box-sizing:border-box;margin-bottom:10px}
  .pick2{display:block;width:100%;padding:12px;border-radius:12px;background:#232838;border:1px solid #353c52;color:#e5e7eb;font-weight:600;font-size:14px;cursor:pointer;box-sizing:border-box}
  input[type=file]{display:none}
  img{max-width:100%;max-height:300px;border-radius:10px;margin:14px auto;display:none;border:1px solid #2b3042}
  .pdf-badge{display:none;margin:14px auto;padding:12px 16px;border-radius:10px;background:#1e2433;border:1px solid #353c52;font-size:13px;color:#e5e7eb}
  button{width:100%;padding:13px;border:none;border-radius:12px;background:#22c55e;color:#052e16;font-weight:700;font-size:15px;cursor:pointer;display:none}
  button:disabled{opacity:.6}
  .msg{margin-top:14px;font-size:13px;color:#9ca3af;min-height:18px}
  .ok{color:#4ade80;font-weight:600}
  .err{color:#f87171}
</style>
</head>
<body>
<div class="card">
  <h1>Enviar factura a NoteVault</h1>
  <p>Toma una foto del recibo o elige una imagen o PDF desde tu celular.</p>
  <label class="pick">
    📷 Tomar foto
    <input id="cam" type="file" accept="image/*" capture="environment" />
  </label>
  <label class="pick2">
    📄 Elegir imagen o PDF
    <input id="file" type="file" accept="image/*,application/pdf,.pdf" />
  </label>
  <img id="preview" alt="Vista previa" />
  <div id="pdfBadge" class="pdf-badge"></div>
  <button id="send" type="button">Enviar a mi PC</button>
  <div id="msg" class="msg"></div>
</div>
<script>
const camEl=document.getElementById("cam"),fileEl=document.getElementById("file"),prev=document.getElementById("preview"),pdfBadge=document.getElementById("pdfBadge"),sendBtn=document.getElementById("send"),msg=document.getElementById("msg");
let payload=null;
async function onPicked(f){
  if(!f)return;
  prev.style.display="none";pdfBadge.style.display="none";sendBtn.style.display="none";payload=null;
  const isPdf=f.type==="application/pdf"||/\\.pdf$/i.test(f.name||"");
  msg.className="msg";msg.textContent=isPdf?"Preparando PDF…":"Preparando imagen…";
  try{
    if(isPdf){
      const dataUrl=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result||""));r.onerror=()=>rej(new Error("No se pudo leer el PDF"));r.readAsDataURL(f)});
      payload={dataUrl,filename:(f.name||"factura.pdf").replace(/\\.[^.]+$/,"")+".pdf"};
      pdfBadge.textContent="📄 "+payload.filename;pdfBadge.style.display="block";sendBtn.style.display="block";msg.textContent="PDF listo para enviar.";
      return;
    }
    const img=await new Promise((res,rej)=>{const u=URL.createObjectURL(f);const i=new Image();i.onload=()=>{URL.revokeObjectURL(u);res(i)};i.onerror=()=>{URL.revokeObjectURL(u);rej(new Error("No se pudo leer"))};i.src=u});
    const max=1600,scale=Math.min(1,max/Math.max(img.width,img.height));
    const c=document.createElement("canvas");c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    const dataUrl=c.toDataURL("image/jpeg",0.85);
    payload={dataUrl,filename:(f.name||"factura.jpg").replace(/\\.[^.]+$/,"")+".jpg"};
    prev.src=dataUrl;prev.style.display="block";sendBtn.style.display="block";msg.textContent="Lista para enviar.";
  }catch(e){msg.className="msg err";msg.textContent=String(e&&e.message||"Error leyendo el archivo.");}
}
camEl.addEventListener("change",()=>onPicked(camEl.files&&camEl.files[0]));
fileEl.addEventListener("change",()=>onPicked(fileEl.files&&fileEl.files[0]));
sendBtn.addEventListener("click",async()=>{
  if(!payload)return;sendBtn.disabled=true;msg.className="msg";msg.textContent="Enviando…";
  try{
    const r=await fetch("${safeAction}",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(j.error||"Error al subir");
    msg.className="msg ok";msg.textContent="✓ Factura enviada. Ya podés cerrar esta pestaña.";sendBtn.style.display="none";
  }catch(e){sendBtn.disabled=false;msg.className="msg err";msg.textContent=String(e&&e.message||"Error al enviar.");}
});
</script>
</body>
</html>`;
}

function tokensEqual(expectedBuf: Buffer, candidate: string): boolean {
  const candBuf = Buffer.from(candidate, "utf-8");
  if (candBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, candBuf);
}

function sanitizeUploadFilename(raw: unknown, ext: string): string {
  const leaf = String(raw || "factura").split(/[/\\]/).pop() || "factura";
  const base = leaf
    .replace(/\.\./g, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .slice(0, 60);
  return `${base || "factura"}${ext}`;
}

export class ReceiptCaptureServer {
  private server: http.Server | null = null;
  private session: ActiveSession | null = null;

  async start(opts?: { ttlMs?: number; host?: string }): Promise<CaptureSessionInfo> {
    this.stop();
    const ttlMs = opts?.ttlMs ?? DEFAULT_TTL_MS;
    const host = opts?.host || detectLanIpv4();
    const sessionId = crypto.randomBytes(8).toString("hex");
    const token = crypto.randomBytes(24).toString("hex"); // 192 bits
    const tokenBuf = Buffer.from(token, "utf-8");
    const expiresAt = Date.now() + ttlMs;

    const timer = setTimeout(() => {
      if (this.session?.sessionId === sessionId) {
        this.stop();
      }
    }, ttlMs);
    timer.unref?.();

    const session: ActiveSession = {
      sessionId,
      tokenBuf,
      expiresAt,
      status: "waiting",
      timer,
    };

    const server = http.createServer((req, res) => {
      this.handleRequest(req, res, session);
    });
    server.on("error", () => {
      if (this.session?.sessionId === sessionId) {
        this.stop();
      }
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "0.0.0.0", () => {
        server.off("error", reject);
        server.unref?.();
        resolve();
      });
    });

    const addr = server.address();
    if (!addr || typeof addr === "string") {
      server.close();
      clearTimeout(timer);
      throw new Error("No se pudo iniciar el servidor local de captura.");
    }

    this.server = server;
    this.session = session;
    const port = addr.port;
    const url = `http://${host}:${port}/c/${token}`;
    return {
      sessionId,
      url,
      host,
      port,
      expiresAt,
      qrSvg: renderQrSvg(url),
    };
  }

  private handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    session: ActiveSession,
  ): void {
    const pathname = (req.url || "").split("?")[0] || "/";
    if (this.session?.sessionId !== session.sessionId || Date.now() > session.expiresAt) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Sesión expirada.");
      return;
    }

    if (req.method === "GET" && pathname.startsWith("/c/")) {
      const candidate = pathname.slice(3);
      if (!tokensEqual(session.tokenBuf, candidate)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("No encontrado.");
        return;
      }
      const html = mobileCaptureHtml(`/u/${candidate}`);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(html);
      return;
    }

    if (req.method === "POST" && pathname.startsWith("/u/")) {
      const candidate = pathname.slice(3);
      if (!tokensEqual(session.tokenBuf, candidate)) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "No encontrado." }));
        return;
      }
      if (session.status === "received") {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Ya se recibió una imagen." }));
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let aborted = false;

      req.on("data", (chunk: Buffer) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > MAX_UPLOAD_BYTES) {
          aborted = true;
          res.writeHead(413, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "La imagen supera el límite de 10 MB." }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on("end", () => {
        if (aborted) return;
        if (session.status === "received") {
          res.writeHead(409, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Ya se recibió una imagen." }));
          return;
        }
        const body = Buffer.concat(chunks);
        const contentType = String(req.headers["content-type"] || "").toLowerCase();

        let imgBuf: Buffer | null = null;
        let rawFilename: unknown = "factura";

        if (contentType.includes("application/json")) {
          try {
            const json = JSON.parse(body.toString("utf-8")) as Record<string, unknown>;
            const dataUrl = String(json.dataUrl || "");
            const match = dataUrl.match(/^data:(?:image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i);
            if (match && match[1]) {
              imgBuf = Buffer.from(match[1].replace(/\s+/g, ""), "base64");
              rawFilename = json.filename || "factura";
            }
          } catch {
            imgBuf = null;
          }
        } else {
          imgBuf = body;
        }

        const magic = imgBuf ? detectReceiptFileMagic(imgBuf) : null;
        if (!imgBuf || !magic) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Formato inválido (usa PNG, JPEG, WebP o PDF)." }));
          return;
        }

        session.dataUrl = `data:${magic.mime};base64,${imgBuf.toString("base64")}`;
        session.filename = sanitizeUploadFilename(rawFilename, magic.ext);
        session.status = "received";

        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ ok: true }));

        if (session.closeTimer) clearTimeout(session.closeTimer);
        session.closeTimer = setTimeout(() => {
          if (this.session?.sessionId === session.sessionId) {
            this.closeServerOnly();
          }
        }, CLOSE_AFTER_UPLOAD_MS);
        session.closeTimer.unref?.();
      });

      req.on("error", () => {
        // Client disconnected early; ignore cleanly.
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("No encontrado.");
  }

  poll(sessionId: string): CapturePollResult {
    const s = this.session;
    if (!s || s.sessionId !== sessionId || Date.now() > s.expiresAt) {
      if (s && s.sessionId === sessionId) this.stop();
      return { status: "expired" };
    }
    if (s.status === "received" && s.dataUrl) {
      const result: CapturePollResult = {
        status: "received",
        dataUrl: s.dataUrl,
        filename: s.filename || "factura.jpg",
        expiresAt: s.expiresAt,
      };
      this.stop();
      return result;
    }
    return { status: "waiting", expiresAt: s.expiresAt };
  }

  private closeServerOnly(): void {
    const srv = this.server;
    this.server = null;
    if (srv) {
      try {
        srv.closeAllConnections?.();
        srv.close();
      } catch {
        // ignore close errors
      }
    }
  }

  stop(sessionId?: string): void {
    if (sessionId && this.session && this.session.sessionId !== sessionId) return;
    const s = this.session;
    this.session = null;
    if (s) {
      clearTimeout(s.timer);
      if (s.closeTimer) clearTimeout(s.closeTimer);
      s.dataUrl = undefined;
      s.filename = undefined;
    }
    this.closeServerOnly();
  }
}

let sharedServer: ReceiptCaptureServer | null = null;

export function getReceiptCaptureServer(): ReceiptCaptureServer {
  if (!sharedServer) {
    sharedServer = new ReceiptCaptureServer();
  }
  return sharedServer;
}

export function shutdownAllReceiptCaptureServers(): void {
  if (sharedServer) {
    sharedServer.stop();
    sharedServer = null;
  }
}

process.once("beforeExit", shutdownAllReceiptCaptureServers);
