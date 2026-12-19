/**
 * Real Embedded PostgreSQL Lab powered by @electric-sql/pglite (PostgreSQL WASM).
 * Runs 100% locally in-memory with zero Docker or external server required.
 */

import { Database, Play, RotateCcw, Table2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPglite } from "../../lib/pgliteFactory";

const SEED_SQL = `
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free'
);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  total_cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at DATE NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE
);

INSERT INTO customers (name, email, plan) VALUES
  ('Ana Torres', 'ana@example.com', 'pro'),
  ('Luis Gomez', 'luis@example.com', 'free'),
  ('Maya Chen', 'maya@example.com', 'pro')
ON CONFLICT DO NOTHING;

INSERT INTO orders (customer_id, total_cents, status, created_at) VALUES
  (1, 4900, 'paid', '2026-12-01'),
  (1, 12900, 'paid', '2026-12-10'),
  (2, 2900, 'pending', '2026-12-12')
ON CONFLICT DO NOTHING;

INSERT INTO tasks (title, done) VALUES
  ('Setup PostgreSQL sandbox', TRUE),
  ('Write LEFT JOIN query', FALSE),
  ('Inspect EXPLAIN plan', FALSE)
ON CONFLICT DO NOTHING;
`;

interface QueryResultState {
  columns: string[];
  rows: Record<string, unknown>[];
  ms: number;
  error: string;
  explainText?: string;
}

export function SqlDatabaseLab({
  initialSql,
  seedSql,
  onUseAnswer,
}: {
  initialSql?: string;
  seedSql?: string;
  onUseAnswer?: (answer: string) => void;
}) {
  const [sql, setSql] = useState(
    initialSql?.trim() ||
      "SELECT c.name, COUNT(o.id) AS order_count, COALESCE(SUM(o.total_cents), 0) AS total_cents\nFROM customers c\nLEFT JOIN orders o ON o.customer_id = c.id\nGROUP BY c.id, c.name\nORDER BY total_cents DESC;",
  );
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [tables, setTables] = useState<string[]>([]);
  const [result, setResult] = useState<QueryResultState | null>(null);
  const dbRef = useRef<{ query: (q: string) => Promise<{ rows: Record<string, unknown>[]; fields: Array<{ name: string }> }>; exec: (q: string) => Promise<unknown>; close: () => Promise<void> } | null>(null);
  const mountedRef = useRef(true);
  const bootSeqRef = useRef(0);

  const bootDb = useCallback(async () => {
    const seq = ++bootSeqRef.current;
    setReady(false);
    setResult(null);
    try {
      if (dbRef.current) {
        const prev = dbRef.current;
        dbRef.current = null;
        await prev.close().catch(() => {});
      }
      const db = await createPglite();
      if (!mountedRef.current || seq !== bootSeqRef.current) {
        void db.close().catch(() => {});
        return;
      }
      await db.exec(seedSql?.trim() || SEED_SQL);
      if (!mountedRef.current || seq !== bootSeqRef.current) {
        void db.close().catch(() => {});
        return;
      }
      dbRef.current = db as unknown as typeof dbRef.current;
      const tbls = await db.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;",
      );
      if (!mountedRef.current || seq !== bootSeqRef.current) {
        if (dbRef.current === (db as unknown as typeof dbRef.current)) dbRef.current = null;
        void db.close().catch(() => {});
        return;
      }
      setTables(tbls.rows.map((r) => r.table_name));
      setReady(true);
    } catch (e) {
      if (!mountedRef.current || seq !== bootSeqRef.current) return;
      setResult({
        columns: [],
        rows: [],
        ms: 0,
        error: `No se pudo iniciar PostgreSQL (PGlite): ${(e as Error).message}`,
      });
    }
  }, [seedSql]);

  useEffect(() => {
    mountedRef.current = true;
    void bootDb();
    return () => {
      mountedRef.current = false;
      bootSeqRef.current += 1;
      if (dbRef.current) {
        const cur = dbRef.current;
        dbRef.current = null;
        void cur.close().catch(() => {});
      }
    };
  }, [bootDb]);

  const runQuery = async (withExplain = false) => {
    const db = dbRef.current;
    if (!db || !sql.trim()) return;
    setRunning(true);
    const t0 = performance.now();
    try {
      const trimmed = sql.trim();
      if (withExplain) {
        const exp = await db.query(`EXPLAIN ${trimmed}`);
        const lines = exp.rows.map((r) => String(Object.values(r)[0] ?? "")).join("\n");
        setResult({
          columns: ["QUERY PLAN"],
          rows: exp.rows,
          ms: Math.round(performance.now() - t0),
          error: "",
          explainText: lines,
        });
      } else {
        const res = await db.query(trimmed);
        const tbls = await db.query(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;",
        );
        setTables(tbls.rows.map((r) => String(r.table_name ?? "")));
        const cols = res.fields?.map((f) => f.name) ?? (res.rows[0] ? Object.keys(res.rows[0]) : []);
        setResult({
          columns: cols,
          rows: res.rows ?? [],
          ms: Math.round(performance.now() - t0),
          error: "",
        });
      }
    } catch (e) {
      setResult({
        columns: [],
        rows: [],
        ms: Math.round(performance.now() - t0),
        error: (e as Error).message || String(e),
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5" data-testid="sql-database-lab">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex items-center gap-2">
          <Database size={15} className="text-amber-400" />
          <span className="text-[12.5px] font-bold text-text">PostgreSQL Sandbox (PGlite WASM)</span>
          <span className="rounded bg-panel px-1.5 py-0.5 font-mono text-[10px] text-dim">
            {ready ? "En memoria · Listo" : "Iniciando…"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!ready || running}
            onClick={() => void runQuery(false)}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
          >
            <Play size={11} /> Ejecutar SQL
          </button>
          <button
            type="button"
            disabled={!ready || running}
            onClick={() => void runQuery(true)}
            className="rounded-lg border border-line bg-panel px-2.5 py-1 text-[11.5px] font-medium text-text hover:bg-hover disabled:opacity-50"
          >
            EXPLAIN
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => void bootDb()}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2 py-1 text-[11px] text-dim hover:text-text"
            title="Reiniciar tablas de prueba"
          >
            <RotateCcw size={11} /> Reset DB
          </button>
          {onUseAnswer && (
            <button
              type="button"
              onClick={() => {
                const outputPreview = result && !result.error
                  ? `\n-- Verified Output (${result.rows.length} rows, ${result.ms}ms):\n-- ${JSON.stringify(result.rows.slice(0, 5))}`
                  : "";
                onUseAnswer(`${sql.trim()}${outputPreview}`);
              }}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              Usar como respuesta
            </button>
          )}
        </div>
      </div>

      {/* Tables bar */}
      {tables.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 text-faint">
            <Table2 size={12} /> Tablas:
          </span>
          {tables.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSql(`SELECT * FROM ${t} LIMIT 20;`)}
              className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-[10.5px] text-dim hover:border-accent hover:text-text"
            >
              {t}
            </button>
          ))}
        </div>
      )}

      <textarea
        value={sql}
        onChange={(e) => setSql(e.target.value)}
        rows={6}
        aria-label="Editor SQL PostgreSQL"
        spellCheck={false}
        className="w-full rounded-lg border border-line bg-bg p-2.5 font-mono text-[12px] text-text focus:border-accent focus:outline-none"
      />

      {result && (
        <div className="rounded-lg border border-line bg-bg p-2.5 text-[11.5px]">
          {result.error ? (
            <p className="font-mono text-danger">{result.error}</p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between font-mono text-[10.5px] text-dim">
                <span>{result.rows.length} fila(s)</span>
                <span>{result.ms} ms</span>
              </div>
              {result.columns.length > 0 && result.rows.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-line text-accent-text">
                        {result.columns.map((c) => (
                          <th key={c} className="px-2 py-1">{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.slice(0, 25).map((r, i) => (
                        <tr key={i} className="border-b border-line/40 text-text">
                          {result.columns.map((c) => (
                            <td key={c} className="px-2 py-1">{r[c] === null ? "NULL" : String(r[c])}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="font-mono text-emerald-300">Comando ejecutado correctamente.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
