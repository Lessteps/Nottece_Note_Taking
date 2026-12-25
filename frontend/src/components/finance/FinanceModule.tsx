import { CalendarRange, Gauge, LayoutDashboard, Sun, Target, Wallet } from "lucide-react";
import { useEffect } from "react";
import { formatMoney } from "../../lib/money";
import { useFinance, type FinView } from "../../store/finance";
import { cn } from "../ui";
import { ModuleSidebar } from "../ModuleSidebar";
import { AccountDialog } from "./AccountDialog";
import { Accounts } from "./Accounts";
import { Budget } from "./Budget";
import { Categories, CategoryDialog } from "./Categories";
import { CsvImportDialog } from "./CsvImportDialog";
import { Diario } from "./Diario";
import { ExecutiveDashboard } from "./ExecutiveDashboard";
import { ExportDialog } from "./ExportDialog";
import { Forecast } from "./Forecast";
import { FinGoalDialog, FinGoals } from "./Goals";
import { MovementDialog } from "./MovementDialog";
import { ReceiptScannerModal } from "./ReceiptScannerModal";
import { Receipts } from "./Receipts";
import { Reports } from "./Reports";
import { RecurringDialog, Recurrents } from "./Recurrents";
import { Sheet } from "./Sheets";

/** Sidebar entries group related views; each group shows its views as tabs above the content. */
const GROUPS: Array<{ id: FinView; tabs: Array<{ id: FinView; label: string }> }> = [
  { id: "diario", tabs: [{ id: "diario", label: "Diario" }] },
  { id: "resumen", tabs: [{ id: "resumen", label: "Resumen" }] },
  {
    id: "presupuesto",
    tabs: [
      { id: "presupuesto", label: "Sobres" },
      { id: "recurrentes", label: "Recurrentes" },
      { id: "categorias", label: "Categorías" },
    ],
  },
  {
    id: "cuentas",
    tabs: [
      { id: "cuentas", label: "Cuentas" },
      { id: "proyeccion", label: "Proyección" },
    ],
  },
  { id: "metas", tabs: [{ id: "metas", label: "Metas" }] },
  {
    id: "periodo",
    tabs: [
      { id: "periodo", label: "Movimientos" },
      { id: "facturas", label: "Facturas" },
      { id: "informes", label: "Informes" },
    ],
  },
];

export const groupOf = (view: FinView) => GROUPS.find((g) => g.tabs.some((t) => t.id === view)) ?? GROUPS[0]!;

export function FinanceModule() {
  const view = useFinance((s) => s.view);
  const setView = useFinance((s) => s.setView);
  const load = useFinance((s) => s.load);
  const loaded = useFinance((s) => s.loaded);
  const sidebar = useFinance((s) => s.sidebar);
  const openGoal = useFinance((s) => s.openGoal);
  const importOpen = useFinance((s) => s.importOpen);
  const setImportOpen = useFinance((s) => s.setImportOpen);
  const exportOpen = useFinance((s) => s.exportOpen);
  const setExportOpen = useFinance((s) => s.setExportOpen);
  const exportScope = useFinance((s) => s.exportScope);

  useEffect(() => {
    void load();
  }, [load]);

  const m = sidebar?.month;
  const meta = useFinance((s) => s.meta);
  return (
    <div className="flex min-w-0 flex-1">
      <ModuleSidebar title="Finanzas" active={groupOf(view).id} onSelect={(id) => setView(id as FinView)}
        items={[
          { id: "diario", label: "Diario", icon: <Sun />, badge: sidebar?.pending || "" },
          { id: "resumen", label: "Resumen", icon: <LayoutDashboard /> },
          { id: "presupuesto", label: "Presupuesto", icon: <Gauge /> },
          { id: "cuentas", label: "Cuentas", icon: <Wallet /> },
          { id: "metas", label: "Metas financieras", icon: <Target /> },
          { id: "periodo", label: "Periodo", icon: <CalendarRange /> },
        ]}>
        {m && (
          <div className="space-y-4 px-4 pt-4">
            {sidebar?.accounts_summary && sidebar.accounts_summary.account_count > 0 && (
              <div>
                <div className="mb-1 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">Patrimonio neto</div>
                <button
                  type="button"
                  onClick={() => setView("cuentas")}
                  className="text-[18px] font-semibold hover:underline"
                  style={{ color: sidebar.accounts_summary.net_worth_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}
                >
                  {formatMoney(sidebar.accounts_summary.net_worth_cents, meta?.currency, true)}
                </button>
                <div className="text-[11px] text-faint">
                  {sidebar.accounts_summary.account_count} {sidebar.accounts_summary.account_count === 1 ? "cuenta" : "cuentas"}
                </div>
              </div>
            )}
            <div>
              <div className="mb-1 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">Ahorro total</div>
              <div className="text-[18px] font-semibold text-text">{formatMoney(sidebar!.total_saved, meta?.currency)}</div>
              {sidebar!.goals.map((g) => (
                <button key={g.id} type="button" onClick={() => openGoal(g.id)} className="block w-full truncate text-left text-[11.5px] text-dim hover:text-text">
                  {g.name}: {formatMoney(g.saved, meta?.currency)}
                </button>
              ))}
              {sidebar!.general !== 0 && <div className="text-[11.5px] text-faint">General: {formatMoney(sidebar!.general, meta?.currency)}</div>}
            </div>
          </div>
        )}
      </ModuleSidebar>
      <main className="@container flex min-w-0 flex-1 flex-col bg-surface">
        {loaded && groupOf(view).tabs.length > 1 && (
          <div role="tablist" aria-label="Secciones" data-finance-tabs className="flex flex-none items-center gap-1 border-b border-line px-6 pt-2">
            {groupOf(view).tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={view === t.id}
                onClick={() => setView(t.id)}
                className={cn(
                  "-mb-px border-b-2 px-3 py-1.5 text-[12.5px] font-medium transition",
                  view === t.id ? "border-accent text-text" : "border-transparent text-dim hover:text-text",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        {!loaded ? <div className="grid flex-1 place-items-center text-[13px] text-faint">Cargando finanzas…</div>
          : view === "diario" ? <Diario />
            : view === "resumen" ? <ExecutiveDashboard />
            : view === "presupuesto" ? <Budget />
            : view === "proyeccion" ? <Forecast />
            : view === "periodo" ? <Sheet />
              : view === "cuentas" ? <Accounts />
              : view === "facturas" ? <Receipts />
              : view === "informes" ? <Reports />
              : view === "recurrentes" ? <Recurrents />
              : view === "metas" ? <FinGoals /> : <Categories />}
      </main>
      <MovementDialog />
      <AccountDialog />
      <FinGoalDialog />
      <CategoryDialog />
      <RecurringDialog />
      <CsvImportDialog isOpen={importOpen} onClose={() => setImportOpen(false)} />
      <ExportDialog isOpen={exportOpen} onClose={() => setExportOpen(false)} initialScope={exportScope} />
      <ReceiptScannerModal />
    </div>
  );
}
