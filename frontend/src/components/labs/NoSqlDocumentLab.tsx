/**
 * Interactive NoSQL Document Sandbox (MongoDB-style JSON query & aggregation engine in-memory).
 * Zero external server required — executes real filter ($gt/$gte/$lt/$lte/$ne/$in) and sort queries on domain JSON documents.
 */

import { Braces, Play, RotateCcw } from "lucide-react";
import { useState } from "react";

const DEFAULT_SEED: { collection: string; docs: Record<string, unknown>[] } = {
  collection: "orders",
  docs: [
    { _id: "ord_1", customer: "Ana", status: "paid", total: 120, tags: ["pro", "priority"] },
    { _id: "ord_2", customer: "Ana", status: "paid", total: 85, tags: ["pro"] },
    { _id: "ord_3", customer: "Carlos", status: "refunded", total: 40, tags: ["free"] },
    { _id: "ord_4", customer: "Elena", status: "pending", total: 210, tags: ["enterprise"] },
  ],
};

function matchesFilter(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [k, cond] of Object.entries(filter)) {
    const val = doc[k];
    if (cond !== null && typeof cond === "object" && !Array.isArray(cond)) {
      const ops = cond as Record<string, unknown>;
      if ("$gt" in ops && !(Number(val) > Number(ops.$gt))) return false;
      if ("$gte" in ops && !(Number(val) >= Number(ops.$gte))) return false;
      if ("$lt" in ops && !(Number(val) < Number(ops.$lt))) return false;
      if ("$lte" in ops && !(Number(val) <= Number(ops.$lte))) return false;
      if ("$ne" in ops && val === ops.$ne) return false;
      if ("$in" in ops && Array.isArray(ops.$in) && !ops.$in.includes(val)) return false;
      if ("$exists" in ops && Boolean(ops.$exists) !== (val !== undefined)) return false;
    } else if (Array.isArray(val)) {
      if (!val.includes(cond)) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

export function NoSqlDocumentLab({
  seed,
  initialQuery,
  onUseAnswer,
}: {
  seed?: { collection: string; docs: Record<string, unknown>[] };
  initialQuery?: string;
  onUseAnswer?: (answer: string) => void;
}) {
  const activeSeed = seed ?? DEFAULT_SEED;
  const [queryText, setQueryText] = useState(
    initialQuery?.trim() || JSON.stringify({ filter: { status: "paid", total: { $gte: 80 } }, sort: { total: -1 } }, null, 2),
  );
  const [output, setOutput] = useState<string>("");
  const [error, setError] = useState<string>("");

  const runQuery = () => {
    setError("");
    try {
      const parsed = JSON.parse(queryText) as {
        filter?: Record<string, unknown>;
        sort?: Record<string, 1 | -1>;
        groupBy?: string;
      };
      const filter = parsed.filter ?? {};
      let matched = activeSeed.docs.filter((d) => matchesFilter(d, filter));
      if (parsed.sort) {
        const [field, dir] = Object.entries(parsed.sort)[0] ?? [];
        if (field) {
          matched = [...matched].sort((a, b) => {
            const av = a[field] as string | number;
            const bv = b[field] as string | number;
            return av < bv ? (dir === -1 ? 1 : -1) : av > bv ? (dir === -1 ? -1 : 1) : 0;
          });
        }
      }
      if (parsed.groupBy) {
        const groups = new Map<string, { _id: string; count: number; totalSum: number }>();
        for (const doc of matched) {
          const gk = String(doc[parsed.groupBy] ?? "null");
          const cur = groups.get(gk) ?? { _id: gk, count: 0, totalSum: 0 };
          cur.count += 1;
          cur.totalSum += Number(doc.total ?? doc.score ?? 0);
          groups.set(gk, cur);
        }
        setOutput(JSON.stringify([...groups.values()], null, 2));
      } else {
        setOutput(JSON.stringify(matched, null, 2));
      }
    } catch (e) {
      setError(`JSON o consulta inválida: ${(e as Error).message}`);
    }
  };

  return (
    <div className="space-y-3" data-testid="nosql-document-lab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-text">
          <Braces size={14} className="text-emerald-400" />
          <span>NoSQL Sandbox · Colección `{activeSeed.collection}` ({activeSeed.docs.length} docs)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setQueryText(JSON.stringify({ filter: { status: "paid" }, sort: { total: -1 } }, null, 2));
              setOutput("");
              setError("");
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-dim hover:text-text"
          >
            <RotateCcw size={11} /> Reset
          </button>
          <button
            type="button"
            onClick={runQuery}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-emerald-800"
          >
            <Play size={11} /> Ejecutar consulta
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-faint">
            Documentos en `{activeSeed.collection}`
          </span>
          <pre className="max-h-44 overflow-auto rounded-lg border border-line bg-bg p-2.5 font-mono text-[11px] text-dim">
            {JSON.stringify(activeSeed.docs, null, 2)}
          </pre>
        </div>
        <div className="space-y-1">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-faint">
            Consulta JSON (`filter`, `sort`, `groupBy`)
          </span>
          <textarea
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            rows={8}
            className="w-full resize-y rounded-lg border border-line bg-bg p-2.5 font-mono text-[11.5px] text-text focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 font-mono text-[11.5px] text-red-200">
          {error}
        </p>
      )}

      {output && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300">
              Resultado ejecutado
            </span>
            {onUseAnswer && (
              <button
                type="button"
                onClick={() => onUseAnswer(`// NoSQL Query (${activeSeed.collection}):\n${queryText}\n\n// Output:\n${output}`)}
                className="text-[11px] font-medium text-accent-text hover:underline"
              >
                Usar consulta + resultado como entrega
              </button>
            )}
          </div>
          <pre className="max-h-40 overflow-auto rounded-lg border border-emerald-500/30 bg-bg p-2.5 font-mono text-[11px] text-emerald-100">
            {output}
          </pre>
        </div>
      )}
    </div>
  );
}
