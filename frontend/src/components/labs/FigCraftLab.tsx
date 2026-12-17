/**
 * Interactive FigCraft UX/UI Design Lab (Figma-inspired vector & Auto Layout sandbox).
 * Supports Frames, Auto Layout (row/col, 8pt padding & gap), semantic design tokens,
 * reusable UI pattern presets (Navbar, Pricing Card, Modal), and JSON spec export for verification.
 */

import { Copy, LayoutGrid, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "../ui";

export type FigNodeKind = "frame" | "text" | "button" | "input" | "badge";

export interface FigCraftNode {
  id: string;
  kind: FigNodeKind;
  name: string;
  text: string;
  bg: string;
  fg: string;
  padding: number;
  radius: number;
  fontSize: number;
  fullWidth?: boolean;
}

export interface FigCraftFrameSpec {
  name: string;
  direction: "row" | "column";
  padding: number;
  gap: number;
  width: number;
  bg: string;
  nodes: FigCraftNode[];
}

const TOKENS = [
  { name: "Surface/Dark", bg: "#111827", fg: "#f8fafc" },
  { name: "Surface/Card", bg: "#1e293b", fg: "#f1f5f9" },
  { name: "Brand/Primary", bg: "#6366f1", fg: "#ffffff" },
  { name: "Feedback/Success", bg: "#16a34a", fg: "#ffffff" },
  { name: "Feedback/Danger", bg: "#dc2626", fg: "#ffffff" },
  { name: "Surface/Light", bg: "#f8fafc", fg: "#0f172a" },
];

const PRESETS: Record<string, FigCraftFrameSpec> = {
  navbar: {
    name: "Top Navbar (Auto Layout)",
    direction: "row",
    padding: 16,
    gap: 16,
    width: 640,
    bg: "#111827",
    nodes: [
      { id: "n1", kind: "text", name: "Brand", text: "Nottece", bg: "transparent", fg: "#f8fafc", padding: 4, radius: 4, fontSize: 16 },
      { id: "n2", kind: "input", name: "Search", text: "Search docs...", bg: "#1e293b", fg: "#94a3b8", padding: 8, radius: 8, fontSize: 12, fullWidth: true },
      { id: "n3", kind: "button", name: "Primary CTA", text: "Get started", bg: "#6366f1", fg: "#ffffff", padding: 8, radius: 8, fontSize: 12 },
    ],
  },
  card: {
    name: "Pricing Card (8pt Grid)",
    direction: "column",
    padding: 24,
    gap: 16,
    width: 340,
    bg: "#111827",
    nodes: [
      { id: "c1", kind: "badge", name: "Plan Badge", text: "MOST POPULAR", bg: "#312e81", fg: "#c7d2fe", padding: 6, radius: 999, fontSize: 10 },
      { id: "c2", kind: "text", name: "Title", text: "Pro Plan · $19/mo", bg: "transparent", fg: "#f8fafc", padding: 0, radius: 0, fontSize: 20 },
      { id: "c3", kind: "text", name: "Subtitle", text: "Unlimited atomic tracks, PGlite SQL & portfolio sync.", bg: "transparent", fg: "#94a3b8", padding: 0, radius: 0, fontSize: 13 },
      { id: "c4", kind: "button", name: "CTA", text: "Start 14-day trial", bg: "#6366f1", fg: "#ffffff", padding: 12, radius: 10, fontSize: 13, fullWidth: true },
    ],
  },
  modal: {
    name: "Delete Confirmation Modal",
    direction: "column",
    padding: 24,
    gap: 16,
    width: 380,
    bg: "#111827",
    nodes: [
      { id: "m1", kind: "text", name: "Heading", text: "Delete invoice #1042?", bg: "transparent", fg: "#f8fafc", padding: 0, radius: 0, fontSize: 18 },
      { id: "m2", kind: "text", name: "Body", text: "This permanently removes the invoice and cannot be undone.", bg: "transparent", fg: "#94a3b8", padding: 0, radius: 0, fontSize: 13 },
      { id: "m3", kind: "button", name: "Destructive CTA", text: "Delete invoice", bg: "#dc2626", fg: "#ffffff", padding: 10, radius: 8, fontSize: 13, fullWidth: true },
    ],
  },
};

export function FigCraftLab({
  onUseAnswer,
}: {
  onUseAnswer?: (specJson: string) => void;
}) {
  const [frame, setFrame] = useState<FigCraftFrameSpec>(() => PRESETS.card!);
  const [selectedId, setSelectedId] = useState<string>(PRESETS.card!.nodes[0]!.id);

  const selected = frame.nodes.find((n) => n.id === selectedId) ?? frame.nodes[0] ?? null;

  const updateNode = (id: string, patch: Partial<FigCraftNode>) => {
    setFrame((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    }));
  };

  const addNode = (kind: FigNodeKind) => {
    const id = `el_${Date.now().toString(36)}`;
    const next: FigCraftNode = {
      id,
      kind,
      name: `${kind.toUpperCase()} layer`,
      text: kind === "button" ? "Action" : kind === "badge" ? "NEW" : kind === "input" ? "Placeholder..." : "Heading or copy",
      bg: kind === "button" ? "#6366f1" : kind === "input" ? "#1e293b" : kind === "badge" ? "#312e81" : "transparent",
      fg: kind === "input" ? "#94a3b8" : "#f8fafc",
      padding: kind === "text" ? 0 : 8,
      radius: kind === "badge" ? 999 : 8,
      fontSize: kind === "badge" ? 10 : 13,
      fullWidth: kind === "input",
    };
    setFrame((prev) => ({ ...prev, nodes: [...prev.nodes, next] }));
    setSelectedId(id);
  };

  const removeNode = (id: string) => {
    setFrame((prev) => ({ ...prev, nodes: prev.nodes.filter((n) => n.id !== id) }));
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5" data-testid="figcraft-lab">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex items-center gap-2">
          <LayoutGrid size={15} className="text-pink-400" />
          <span className="text-[12.5px] font-bold text-text">FigCraft Lab · UX/UI &amp; Auto Layout</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(["navbar", "card", "modal"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setFrame(PRESETS[k]!);
                setSelectedId(PRESETS[k]!.nodes[0]!.id);
              }}
              className="rounded border border-line bg-panel px-2 py-0.5 text-[11px] capitalize text-dim hover:text-text"
            >
              Preset: {k}
            </button>
          ))}
          {onUseAnswer && (
            <button
              type="button"
              onClick={() => onUseAnswer("```json\n" + JSON.stringify(frame, null, 2) + "\n```")}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              <Copy size={11} /> Exportar Spec a Respuesta
            </button>
          )}
        </div>
      </div>

      {/* Add Element & Frame Auto Layout Controls */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="text-faint">Añadir:</span>
        {(["text", "button", "input", "badge"] as FigNodeKind[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => addNode(k)}
            className="inline-flex items-center gap-1 rounded border border-line bg-panel px-2 py-0.5 text-text hover:bg-hover"
          >
            <Plus size={10} /> {k}
          </button>
        ))}
        <span className="ml-auto text-faint">Auto Layout:</span>
        <button
          type="button"
          onClick={() => setFrame((f) => ({ ...f, direction: f.direction === "row" ? "column" : "row" }))}
          className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-text"
        >
          {frame.direction === "row" ? "Horizontal (Row)" : "Vertical (Col)"}
        </button>
        <label className="inline-flex items-center gap-1 text-dim">
          Pad:
          <select
            value={frame.padding}
            onChange={(e) => setFrame((f) => ({ ...f, padding: Number(e.target.value) }))}
            className="rounded border border-line bg-panel px-1 py-0.5 font-mono text-text"
          >
            {[0, 8, 16, 24, 32].map((v) => <option key={v} value={v}>{v}px</option>)}
          </select>
        </label>
        <label className="inline-flex items-center gap-1 text-dim">
          Gap:
          <select
            value={frame.gap}
            onChange={(e) => setFrame((f) => ({ ...f, gap: Number(e.target.value) }))}
            className="rounded border border-line bg-panel px-1 py-0.5 font-mono text-text"
          >
            {[0, 4, 8, 12, 16, 24].map((v) => <option key={v} value={v}>{v}px</option>)}
          </select>
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_220px]">
        {/* Interactive Canvas Preview */}
        <div
          className="flex min-h-[220px] items-center justify-center overflow-auto rounded-lg border border-line bg-bg p-6"
          style={{
            backgroundImage: "radial-gradient(rgba(148,163,184,0.2) 1px, transparent 1px)",
            backgroundSize: "16px 16px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: frame.direction,
              alignItems: frame.direction === "row" ? "center" : "flex-start",
              padding: frame.padding,
              gap: frame.gap,
              width: "100%",
              maxWidth: frame.width,
              backgroundColor: frame.bg,
              borderRadius: 14,
              border: "1px solid rgba(148,163,184,0.25)",
            }}
          >
            {frame.nodes.map((node) => (
              <div
                key={node.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(node.id)}
                onKeyDown={(e) => { if (e.key === "Enter") setSelectedId(node.id); }}
                style={{
                  backgroundColor: node.bg,
                  color: node.fg,
                  padding: `${node.padding}px ${Math.max(node.padding, node.kind === "button" ? 14 : node.padding)}px`,
                  borderRadius: node.radius,
                  fontSize: node.fontSize,
                  width: node.fullWidth ? "100%" : "auto",
                  fontWeight: node.kind === "button" || node.kind === "badge" ? 600 : 500,
                  textAlign: node.kind === "button" ? "center" : "left",
                }}
                className={cn(
                  "cursor-pointer transition",
                  selected?.id === node.id && "ring-2 ring-pink-400 ring-offset-2 ring-offset-slate-900",
                )}
              >
                {node.text}
              </div>
            ))}
          </div>
        </div>

        {/* Properties Inspector */}
        {selected && (
          <div className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-2.5 text-[11px]">
            <div className="flex items-center justify-between border-b border-line pb-1.5">
              <span className="font-semibold text-text">{selected.name}</span>
              <button
                type="button"
                onClick={() => removeNode(selected.id)}
                className="text-faint hover:text-danger"
                title="Eliminar capa"
              >
                <Trash2 size={12} />
              </button>
            </div>
            <label className="flex flex-col gap-0.5 text-dim">
              Texto
              <input
                type="text"
                value={selected.text}
                onChange={(e) => updateNode(selected.id, { text: e.target.value })}
                className="rounded border border-line bg-bg px-2 py-1 text-text"
              />
            </label>
            <label className="flex items-center justify-between text-dim">
              Fill container (100%)
              <input
                type="checkbox"
                checked={Boolean(selected.fullWidth)}
                onChange={(e) => updateNode(selected.id, { fullWidth: e.target.checked })}
              />
            </label>
            <div className="space-y-1">
              <span className="text-dim">Tokens de color:</span>
              <div className="flex flex-wrap gap-1">
                {TOKENS.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    title={t.name}
                    onClick={() => updateNode(selected.id, { bg: t.bg, fg: t.fg })}
                    style={{ backgroundColor: t.bg }}
                    className="h-5 w-5 rounded border border-line"
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
