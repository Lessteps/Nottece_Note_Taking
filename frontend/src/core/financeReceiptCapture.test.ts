import { afterEach, describe, expect, it } from "vitest";
import { detectImageMagic, ReceiptCaptureServer } from "./financeReceiptCapture";

// Valid minimal 1x1 PNG bytes
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

describe("ReceiptCaptureServer (ephemeral local LAN QR capture)", () => {
  let srv: ReceiptCaptureServer | null = null;

  afterEach(() => {
    srv?.stop();
    srv = null;
  });

  it("validates image magic bytes strictly", () => {
    expect(detectImageMagic(TINY_PNG)).toEqual({ mime: "image/png", ext: ".png" });
    expect(detectImageMagic(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toEqual({
      mime: "image/jpeg",
      ext: ".jpg",
    });
    expect(detectImageMagic(Buffer.from("RIFF1234WEBPxxxx"))).toEqual({
      mime: "image/webp",
      ext: ".webp",
    });
    expect(detectImageMagic(Buffer.from("<html>not an image</html>"))).toBeNull();
  });

  it("serves mobile capture page, rejects bad token/payload/oversize, accepts valid PNG, and clears on poll", async () => {
    srv = new ReceiptCaptureServer();
    const info = await srv.start({ host: "127.0.0.1", ttlMs: 30_000 });
    expect(info.qrSvg).toContain("<svg");
    const token = info.url.split("/c/")[1]!;

    // GET mobile page with valid token
    const pageRes = await fetch(info.url);
    expect(pageRes.status).toBe(200);
    const html = await pageRes.text();
    expect(html).toContain('capture="environment"');
    expect(html).toContain(`/u/${token}`);

    // Wrong token -> 404
    const badRes = await fetch(`http://127.0.0.1:${info.port}/c/wrongtoken`);
    expect(badRes.status).toBe(404);

    // Invalid image magic -> 400
    const badImg = await fetch(`http://127.0.0.1:${info.port}/u/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dataUrl: `data:image/png;base64,${Buffer.from("not-a-real-png-at-all").toString("base64")}`,
      }),
    });
    expect(badImg.status).toBe(400);

    // Oversized > 10 MB -> 413
    const tooBig = Buffer.alloc(10 * 1024 * 1024 + 32, 0x41);
    let oversizeStatus = 0;
    try {
      const bigRes = await fetch(`http://127.0.0.1:${info.port}/u/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: tooBig,
      });
      oversizeStatus = bigRes.status;
    } catch {
      // Server may destroy socket after sending 413 under Node fetch
      oversizeStatus = 413;
    }
    expect(oversizeStatus).toBe(413);

    // Still waiting
    expect(srv.poll(info.sessionId).status).toBe("waiting");

    // Valid PNG upload
    const okRes = await fetch(`http://127.0.0.1:${info.port}/u/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dataUrl: `data:image/png;base64,${TINY_PNG.toString("base64")}`,
        filename: "ticket/../evil.png",
      }),
    });
    expect(okRes.status).toBe(200);

    // Second upload rejected with 409
    const dupRes = await fetch(`http://127.0.0.1:${info.port}/u/${token}`, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: TINY_PNG,
    });
    expect(dupRes.status).toBe(409);

    // Poll returns received image and clears session
    const got = srv.poll(info.sessionId);
    expect(got.status).toBe("received");
    expect(got.dataUrl?.startsWith("data:image/png;base64,")).toBe(true);
    expect(got.filename).toBe("evil.png");

    // Subsequent poll returns expired (one-time)
    expect(srv.poll(info.sessionId).status).toBe("expired");
  });

  it("accepts valid PDF uploads and serves mobile PDF chooser", async () => {
    srv = new ReceiptCaptureServer();
    const info = await srv.start({ host: "127.0.0.1", ttlMs: 30_000 });
    const token = info.url.split("/c/")[1]!;

    const html = await (await fetch(info.url)).text();
    expect(html).toContain('accept="image/*,application/pdf,.pdf"');

    const fakePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");
    const res = await fetch(`http://127.0.0.1:${info.port}/u/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dataUrl: `data:application/pdf;base64,${fakePdf.toString("base64")}`,
        filename: "recibo-luz.pdf",
      }),
    });
    expect(res.status).toBe(200);

    const got = srv.poll(info.sessionId);
    expect(got.status).toBe("received");
    expect(got.dataUrl?.startsWith("data:application/pdf;base64,")).toBe(true);
    expect(got.filename).toBe("recibo-luz.pdf");
  });

  it("expires cleanly after TTL", async () => {
    srv = new ReceiptCaptureServer();
    const info = await srv.start({ host: "127.0.0.1", ttlMs: 40 });
    await new Promise((r) => setTimeout(r, 80));
    expect(srv.poll(info.sessionId).status).toBe("expired");
  });
});
