/**
 * Interactive Backend / HTTP Architecture Lab.
 * Lets learners wire Client -> Auth/Gateway -> Backend Server -> Cache / PostgreSQL / Queue,
 * simulate HTTP requests across the architecture diagram, and inspect hop-by-hop status & payloads.
 */

import { Play, Server } from "lucide-react";
import { useState } from "react";
import { cn } from "../ui";

type NodeToggleKey = "auth" | "cache" | "db" | "queue";

interface SimResult {
  status: number;
  latencyMs: number;
  hops: string[];
  body: string;
}

export function HttpArchitectureLab({
  onUseAnswer,
}: {
  onUseAnswer?: (spec: string) => void;
}) {
  const [method, setMethod] = useState<"GET" | "POST" | "PUT" | "DELETE">("GET");
  const [endpoint, setEndpoint] = useState("/api/orders/42");
  const [hasAuthHeader, setHasAuthHeader] = useState(true);
  const [enabled, setEnabled] = useState<Record<NodeToggleKey, boolean>>({
    auth: true,
    cache: false,
    db: true,
    queue: false,
  });
  const [sim, setSim] = useState<SimResult | null>(null);

  const simulate = () => {
    const hops = [`Client (${method} ${endpoint})`];
    let latencyMs = 8;

    if (enabled.auth) {
      hops.push("Auth Middleware (JWT verify)");
      latencyMs += 6;
      if (!hasAuthHeader) {
        setSim({
          status: 401,
          latencyMs,
          hops: [...hops, "Rejected -> 401 Unauthorized"],
          body: JSON.stringify({ error: "Missing or invalid Authorization header" }, null, 2),
        });
        return;
      }
    }

    hops.push("Backend API Handler");
    latencyMs += 10;

    if (method === "GET" && enabled.cache) {
      hops.push("Redis Cache (HIT)");
      latencyMs += 3;
      setSim({
        status: 200,
        latencyMs,
        hops: [...hops, "Response -> 200 OK (cached)"],
        body: JSON.stringify({ source: "cache", endpoint, ok: true }, null, 2),
      });
      return;
    }

    if (enabled.db) {
      hops.push("PostgreSQL (Query / Transaction)");
      latencyMs += 24;
    }

    if (method === "POST" && enabled.queue) {
      hops.push("Async Job Queue (enqueued slow task)");
      latencyMs += 5;
      setSim({
        status: 202,
        latencyMs,
        hops: [...hops, "Response -> 202 Accepted"],
        body: JSON.stringify({ queued: true, endpoint, idempotencyChecked: true }, null, 2),
      });
      return;
    }

    const status = method === "POST" ? 201 : method === "DELETE" ? 204 : 200;
    setSim({
      status,
      latencyMs,
      hops: [...hops, `Response -> ${status}`],
      body: status === 204 ? "(No Content)" : JSON.stringify({ status, endpoint, persisted: enabled.db }, null, 2),
    });
  };

  const toggle = (k: NodeToggleKey) => setEnabled((prev) => ({ ...prev, [k]: !prev[k] }));

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5" data-testid="http-architecture-lab">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex items-center gap-2">
          <Server size={15} className="text-emerald-400" />
          <span className="text-[12.5px] font-bold text-text">Backend &amp; HTTP Architecture Lab</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={simulate}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-accent-strong"
          >
            <Play size={11} /> Simular Request
          </button>
          {onUseAnswer && (
            <button
              type="button"
              onClick={() =>
                onUseAnswer(
                  JSON.stringify(
                    { request: { method, endpoint, hasAuthHeader }, architecture: enabled, simulation: sim },
                    null,
                    2,
                  ),
                )
              }
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              Exportar Arquitectura
            </button>
          )}
        </div>
      </div>

      {/* Request Controls */}
      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value as typeof method)}
          className="rounded border border-line bg-panel px-2 py-1 font-mono text-text"
        >
          {["GET", "POST", "PUT", "DELETE"].map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <input
          type="text"
          value={endpoint}
          onChange={(e) => setEndpoint(e.target.value)}
          className="min-w-[180px] flex-1 rounded border border-line bg-bg px-2.5 py-1 font-mono text-text"
        />
        <label className="inline-flex items-center gap-1.5 text-dim">
          <input type="checkbox" checked={hasAuthHeader} onChange={(e) => setHasAuthHeader(e.target.checked)} />
          Bearer Token
        </label>
      </div>

      {/* Interactive Node Architecture Diagram */}
      <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg border border-line bg-bg p-3 text-[11.5px]">
        <span className="rounded-lg border border-indigo-400/50 bg-indigo-500/15 px-3 py-1.5 font-semibold text-indigo-200">
          Browser / Client
        </span>
        <span className="text-faint">→</span>
        <button
          type="button"
          onClick={() => toggle("auth")}
          className={cn(
            "rounded-lg border px-3 py-1.5 font-medium transition",
            enabled.auth ? "border-amber-400/60 bg-amber-500/15 text-amber-200" : "border-line bg-panel text-faint line-through",
          )}
        >
          Auth Middleware
        </button>
        <span className="text-faint">→</span>
        <span className="rounded-lg border border-emerald-400/60 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-200">
          Backend API
        </span>
        <span className="text-faint">→</span>
        <div className="flex flex-wrap gap-1.5">
          {([
            ["cache", "Redis Cache"],
            ["db", "PostgreSQL"],
            ["queue", "Job Queue"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => toggle(key)}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 font-medium transition",
                enabled[key] ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200" : "border-line bg-panel text-faint line-through",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {sim && (
        <div className="space-y-1.5 rounded-lg border border-line bg-bg p-2.5 font-mono text-[11px]">
          <div className="flex items-center justify-between">
            <span className={sim.status >= 400 ? "text-danger" : "text-emerald-300"}>
              HTTP {sim.status} · {sim.latencyMs}ms
            </span>
            <span className="text-dim">{sim.hops.join(" → ")}</span>
          </div>
          <pre className="overflow-x-auto text-text">{sim.body}</pre>
        </div>
      )}
    </div>
  );
}
