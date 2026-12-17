/**
 * Live HTML & CSS UI Pattern Sandbox (Atomic Design + Responsive Preview).
 * Lets learners practice real frontend UI pieces (Navbar, Card, Form, Grid) with instant preview.
 */

import { Code2, Monitor, Smartphone, Tablet } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "../ui";

const TEMPLATES = {
  navbar: {
    html: `<header class="nav">\n  <a class="brand" href="#">Nottece</a>\n  <nav aria-label="Primary">\n    <a href="#features">Features</a>\n    <a href="#pricing">Pricing</a>\n  </nav>\n  <button class="cta" type="button">Get Started</button>\n</header>`,
    css: `:root { --space-2: 8px; --space-4: 16px; --accent: #6366f1; }\nbody { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; }\n.nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-4); padding: var(--space-4); border-bottom: 1px solid #1e293b; }\n.brand { font-weight: 700; color: #fff; text-decoration: none; }\nnav { display: flex; gap: var(--space-4); }\nnav a { color: #94a3b8; text-decoration: none; font-size: 14px; }\nnav a:focus-visible, .cta:focus-visible { outline: 2px solid #a5b4fc; outline-offset: 2px; }\n.cta { background: var(--accent); color: #fff; border: 0; border-radius: 8px; padding: 8px 16px; font-weight: 600; cursor: pointer; }`,
  },
  card: {
    html: `<article class="card">\n  <span class="badge">Atomic UI</span>\n  <h2>Pro Plan</h2>\n  <p>Accessible, responsive component using an 8pt spacing scale.</p>\n  <button class="cta" type="button">Upgrade · $19/mo</button>\n</article>`,
    css: `body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; }\n.card { width: 100%; max-width: 320px; background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 24px; display: flex; flex-direction: column; gap: 12px; }\n.badge { align-self: flex-start; background: #312e81; color: #c7d2fe; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 999px; }\nh2, p { margin: 0; }\np { color: #cbd5e1; font-size: 14px; line-height: 1.5; }\n.cta { width: 100%; background: #6366f1; color: #fff; border: 0; border-radius: 10px; padding: 12px 16px; font-weight: 600; cursor: pointer; }`,
  },
};

export function LiveUiLab({
  initialHtml,
  onUseAnswer,
}: {
  initialHtml?: string;
  onUseAnswer?: (combined: string) => void;
}) {
  const [html, setHtml] = useState(initialHtml?.trim() || TEMPLATES.navbar.html);
  const [css, setCss] = useState(TEMPLATES.navbar.css);
  const [viewport, setViewport] = useState<"mobile" | "tablet" | "desktop">("desktop");

  const srcDoc = useMemo(
    () => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${html}</body></html>`,
    [html, css],
  );

  const frameWidth = viewport === "mobile" ? 390 : viewport === "tablet" ? 640 : "100%";

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5" data-testid="live-ui-lab">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex items-center gap-2">
          <Code2 size={15} className="text-sky-400" />
          <span className="text-[12.5px] font-bold text-text">Live HTML &amp; CSS Pattern Sandbox</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setHtml(TEMPLATES.navbar.html); setCss(TEMPLATES.navbar.css); }}
            className="rounded border border-line bg-panel px-2 py-0.5 text-[11px] text-dim hover:text-text"
          >
            Navbar
          </button>
          <button
            type="button"
            onClick={() => { setHtml(TEMPLATES.card.html); setCss(TEMPLATES.card.css); }}
            className="rounded border border-line bg-panel px-2 py-0.5 text-[11px] text-dim hover:text-text"
          >
            Pricing Card
          </button>
          <div className="flex items-center rounded border border-line bg-panel">
            {([
              ["mobile", Smartphone],
              ["tablet", Tablet],
              ["desktop", Monitor],
            ] as const).map(([vp, Icon]) => (
              <button
                key={vp}
                type="button"
                aria-label={`Viewport ${vp}`}
                onClick={() => setViewport(vp)}
                className={cn("p-1", viewport === vp ? "text-accent-text" : "text-dim hover:text-text")}
              >
                <Icon size={13} />
              </button>
            ))}
          </div>
          {onUseAnswer && (
            <button
              type="button"
              onClick={() => onUseAnswer(`\`\`\`html\n${html}\n\`\`\`\n\n\`\`\`css\n${css}\n\`\`\``)}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              Usar como respuesta
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-2 md:grid-cols-2">
        <textarea
          value={html}
          onChange={(e) => setHtml(e.target.value)}
          rows={6}
          aria-label="HTML editor"
          spellCheck={false}
          className="w-full rounded-lg border border-line bg-bg p-2 font-mono text-[11.5px] text-text focus:border-accent focus:outline-none"
        />
        <textarea
          value={css}
          onChange={(e) => setCss(e.target.value)}
          rows={6}
          aria-label="CSS editor"
          spellCheck={false}
          className="w-full rounded-lg border border-line bg-bg p-2 font-mono text-[11.5px] text-text focus:border-accent focus:outline-none"
        />
      </div>

      <div className="flex justify-center overflow-x-auto rounded-lg border border-line bg-bg p-2">
        <iframe
          title="Live UI Preview"
          sandbox=""
          srcDoc={srcDoc}
          style={{ width: frameWidth, height: 220 }}
          className="rounded border border-line bg-slate-950"
        />
      </div>
    </div>
  );
}
