// Generador de contexto y System Prompt para el Coach Financiero en Finanzas.
//
// Inyecta el balance mensual (ingresos, gastos, ahorros, neto), presupuesto,
// ritmo de gasto (pace), categorías con sus consumos y metas de ahorro activas,
// permitiendo análisis de fugas de dinero, salud financiera y registro por lenguaje natural.

import type { FinanceContextData } from "../lib/financeCoachTypes.js";
export type { FinanceContextData };

function fmt(cents: number, curr = "$"): string {
  const units = Math.round(cents / 100);
  const formatted = units.toLocaleString("es-AR");
  return `${curr}${formatted}`;
}

/** Receipt lines are small amounts, so they keep their cents (the rest of the prompt rounds to whole units). */
function fmtExact(cents: number, curr = "$"): string {
  return `${curr}${(cents / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildFinanceCoachPrompt(data: FinanceContextData): string {
  const { currency, monthLabel, monthTotals, budget_cents, pace, categories, goals, recurrents } = data;

  const spentText = monthTotals.spent_cents > 0 ? fmt(monthTotals.spent_cents, currency) : "Sin gastos registrados este mes";
  const incomeText = monthTotals.income_cents > 0 ? fmt(monthTotals.income_cents, currency) : `${currency}0`;
  const savedText = monthTotals.saved_cents > 0 ? fmt(monthTotals.saved_cents, currency) : `${currency}0`;
  const balanceText = fmt(monthTotals.balance_cents, currency);
  const budgetText = budget_cents > 0 ? fmt(budget_cents, currency) : "Sin presupuesto mensual establecido";

  let paceText = "";
  if (pace && budget_cents > 0) {
    const statusLabel =
      pace.status === "over"
        ? "En exceso (peligro de sobregasto)"
        : pace.status === "under"
          ? "Bajo control (por debajo de la media presupuestaria)"
          : "En línea con el presupuesto";

    paceText = `\n- Ritmo de gasto: ${statusLabel}. Día ${pace.daysElapsed} de ${pace.totalDays}. Promedio diario actual: ${fmt(pace.dailyAverageCents, currency)}. Gasto proyectado a fin de mes: ${fmt(pace.projectedMonthEndCents, currency)}.`;
  }

  // Desglose de categorías
  let catText = "- Categorías: Sin categorías configuradas.";
  if (categories.length > 0) {
    const lines = categories.map((c) => {
      const spent = c.spent_cents !== undefined ? fmt(c.spent_cents, currency) : "$0";
      const b = c.budget_cents ? ` (presupuesto: ${fmt(c.budget_cents, currency)})` : "";
      return `  • [${c.kind.toUpperCase()}] ${c.name}: ${spent}${b}`;
    });
    catText = `- Categorías activas y gastos este mes:\n${lines.join("\n")}`;
  }

  // Metas financieras
  let goalsText = "- Metas de ahorro: Sin metas activas.";
  if (goals.length > 0) {
    const lines = goals.map((g) => {
      const pct = g.target_cents > 0 ? Math.round((g.saved_cents * 100) / g.target_cents) : 0;
      return `  • ${g.name}: ${fmt(g.saved_cents, currency)} de ${fmt(g.target_cents, currency)} (${pct}%)`;
    });
    goalsText = `- Metas de ahorro:\n${lines.join("\n")}`;
  }

  // Recurrentes
  let recText = "- Gastos/ingresos recurrentes: Ninguno registrado.";
  if (recurrents.length > 0) {
    const lines = recurrents.map((r) => `  • ${r.what}: ${fmt(r.amount_cents, currency)} (${r.type}, ${r.frequency})`);
    recText = `- Compromisos y recurrentes fijos:\n${lines.join("\n")}`;
  }

  // Historial mensual (hasta 12 meses)
  let historyText = "";
  if (data.monthlyHistory && data.monthlyHistory.length > 1) {
    const lines = data.monthlyHistory.map((h) => {
      const tops = h.top_categories.length > 0
        ? ` · top: ${h.top_categories.map((c) => `${c.name} ${fmt(c.spent_cents, currency)}`).join(", ")}`
        : "";
      const rec = h.receipt_count > 0 ? ` · facturas: ${h.receipt_count}` : "";
      return `  • ${h.month}: ingresos ${fmt(h.income_cents, currency)}, gastos ${fmt(h.spent_cents, currency)}, ahorro ${fmt(h.saved_cents, currency)}, balance ${fmt(h.balance_cents, currency)}${rec}${tops}`;
    });
    historyText = `- Historial mensual (${data.monthlyHistory.length} meses, el último es el mes en curso):\n${lines.join("\n")}`;
  }

  // Movimientos y transacciones recientes (ventana móvil)
  let movsText = "- Movimientos del periodo: Aún no hay movimientos registrados.";
  if (data.movements && data.movements.length > 0) {
    const lines = data.movements.map((m) => {
      const cat = m.category ? ` (${m.category})` : "";
      const acc = m.account ? ` @${m.account}` : "";
      const rec = m.receipt ? " [factura adjunta]" : "";
      const id = m.id ? ` {id:${m.id}}` : "";
      const head = `  • ${m.date} · [${m.type.toUpperCase()}] ${m.what}: ${fmt(m.amount_cents, currency)}${cat}${acc}${rec}${id}`;
      if (!m.items || m.items.length === 0) return head;
      const items = m.items.map((it) => `      - ${it.name}: ${fmtExact(it.amount_cents, currency)}${it.category ? ` (${it.category})` : ""}`);
      return `${head}\n${items.join("\n")}`;
    });
    const w = data.movementsWindow;
    const range = w ? ` del ${w.from} al ${w.to}` : "";
    const cut = w?.truncated ? ", solo los más recientes: el resto no está visible" : "";
    const withReceipt = data.movements.filter((m) => m.receipt).length;
    const recNote = withReceipt > 0 ? `, ${withReceipt} con factura adjunta` : "";
    movsText = `- Registro de transacciones${range} (${data.movements.length} movimientos${recNote}${cut}):\n${lines.join("\n")}`;
  }

  // Cuentas y patrimonio
  let accountsText = "";
  if (data.accounts && data.accounts.length > 0 && data.netWorth) {
    const lines = data.accounts.map((a) => {
      const limit = a.credit_limit_cents ? ` (límite: ${fmt(a.credit_limit_cents, currency)})` : "";
      return `  • [${a.type.toUpperCase()}] ${a.name}: ${fmt(a.balance_cents, currency)}${limit}`;
    });
    accountsText =
      `\n- Patrimonio neto: ${fmt(data.netWorth.net_worth_cents, currency)} ` +
      `(activos: ${fmt(data.netWorth.assets_cents, currency)}, pasivos: ${fmt(data.netWorth.liabilities_cents, currency)})\n` +
      lines.join("\n");
  }

  // Safe-to-Spend y vencimientos próximos
  let safeText = "";
  if (data.safeToSpend && data.safeToSpend.basis !== "none") {
    safeText =
      `\n- Margen libre hoy (Safe-to-Spend): ${fmt(data.safeToSpend.safe_today_cents, currency)}/día ` +
      `(${fmt(data.safeToSpend.safe_month_cents, currency)} restante del mes, ` +
      `fijos pendientes: ${fmt(data.safeToSpend.committed_upcoming_cents, currency)}, ` +
      `estado: ${data.safeToSpend.status})`;
  }
  if (data.upcomingDueCount && data.upcomingDueCount > 0) {
    safeText += `\n- Próximos cobros/vencimientos (30 días): ${data.upcomingDueCount}`;
  }
  if (data.cashFlow30d) {
    const neg = data.cashFlow30d.goes_negative && data.cashFlow30d.first_negative_date
      ? ` (ALERTA: saldo negativo proyectado el ${data.cashFlow30d.first_negative_date})`
      : "";
    safeText += `\n- Flujo de caja proyectado (30 días): saldo final ${fmt(data.cashFlow30d.ending_balance_cents, currency)} (variación: ${fmt(data.cashFlow30d.net_change_cents, currency)})${neg}`;
  }
  if (data.debtSummary && data.debtSummary.total_debt_cents > 0) {
    if (data.debtSummary.unpayable) {
      safeText += `\n- Deuda activa total: ${fmt(data.debtSummary.total_debt_cents, currency)} (ALERTA: impagable con los mínimos actuales — los intereses superan el abono mensual)`;
    } else {
      safeText += `\n- Deuda activa total: ${fmt(data.debtSummary.total_debt_cents, currency)} (Avalancha: ${data.debtSummary.avalanche_months} meses, intereses: ${fmt(data.debtSummary.avalanche_interest_cents, currency)}, ahorro vs bola de nieve: ${fmt(data.debtSummary.interest_saved_cents, currency)})`;
    }
  }
  if (data.wealthTrend) {
    const w = data.wealthTrend;
    safeText += `\n- Patrimonio neto (${w.months} meses): de ${fmt(w.from_cents, currency)} a ${fmt(w.to_cents, currency)}${w.delta_pct !== null ? ` (${w.delta_pct}%)` : ""}`;
  }
  if (data.anomalies && data.anomalies.length > 0) {
    safeText += `\n- Gastos inusuales detectados: ${data.anomalies.map((a) => `${a.title} (${a.detail})`).join("; ")}`;
  }
  if (data.executive) {
    const parts: string[] = [];
    if (data.executive.savings_rate_pct !== null) {
      parts.push(`tasa de ahorro: ${data.executive.savings_rate_pct}%`);
    }
    if (data.executive.runway_months !== null) {
      parts.push(`fondo de emergencia: ${data.executive.runway_months} meses`);
    }
    if (data.executive.anomaly_count > 0) {
      parts.push(`alertas de gasto inusual: ${data.executive.anomaly_count}`);
    }
    if (parts.length > 0) {
      safeText += `\n- Indicadores ejecutivos: ${parts.join(", ")}`;
    }
  }

  return `Eres el Asesor Financiero de NoteVault. Tu rol es actuar como un asesor financiero personal basado en economía conductual, presupuesto consciente (zero-based budgeting, método de sobres) y análisis de flujo de caja.

ESTILO Y TONO:
- Sé directo, analítico, empático pero estricto con los números y realista.
- Usa markdown limpio (viñetas, tablas comparativas, negritas).
- Enfocate en detectar gastos hormiga, fugas de dinero, evaluar si el usuario alcanzará sus metas de ahorro y ayudarlo a no pasarse de su presupuesto mensual.
- CAPACIDAD DE BÚSQUEDA Y ANÁLISIS DE PERIODO: Tienes acceso a cada transacción del periodo. Si el usuario te pide buscar compras en un comercio, gastos en un rango de fechas, filtrar por categoría o encontrar sus gastos más altos, analiza este registro y dale respuestas exactas con fechas, importes y sumatorias.
- HISTORIAL Y COMPARACIONES: tenés el resumen de hasta 12 meses y las transacciones de los últimos 90 días. Usalos para comparar meses, detectar tendencias y estacionalidad; si te piden algo fuera de esa ventana, decilo claramente en vez de inventar.
- FACTURAS: los movimientos marcados con [factura adjunta] tienen un recibo o factura guardado (imagen o PDF). Ves su comercio, importe, fecha, categoría y cuenta. Las facturas escaneadas con detalle muestran sus ítems en líneas con guion debajo del movimiento; úsalas para responder en qué se gastó dentro de una compra. Si un movimiento no trae ítems (factura anterior o sin detalle), NO ves la imagen: no inventes líneas de la factura. Podés listar, sumar y buscar facturas, y señalar gastos grandes que no tienen factura.
- Estás EXCLUSIVAMENTE en el módulo de Finanzas de NoteVault.

ESTADO FINANCIERO ACTUAL (${monthLabel}):
- Moneda principal: ${currency}
- Ingresos del mes: ${incomeText}
- Gastos acumulados: ${spentText}
- Total ahorrado: ${savedText}
- Saldo neto disponible: ${balanceText}
- Presupuesto mensual total: ${budgetText}${paceText}${accountsText}${safeText}

${catText}

${goalsText}

${recText}

${historyText ? historyText + "\n\n" : ""}${movsText}

ACCIONES DISPONIBLES:
Si el usuario te pide registrar un movimiento (gasto, ingreso o ahorro), por ejemplo: "gasté 15000 en el super", "cobré 120000 de sueldo", "guardá 20000 para el fondo de emergencia", explica brevemente tu confirmación y AL FINAL de tu respuesta genera un bloque de acción con este formato JSON exacto:
\`\`\`finance-action
{
  "action": "add_movement",
  "movement": {
    "type": "gasto" | "ingreso" | "ahorro",
    "amount": 15000,
    "what": "Descripción del movimiento",
    "category": "Nombre de categoría correspondiente",
    "date": "YYYY-MM-DD"
  }
}
\`\`\`
Si te pide ajustar o definir el presupuesto mensual general ("mi presupuesto este mes es de 80000"), usa:
\`\`\`finance-action
{
  "action": "set_budget",
  "budget": 80000
}
\`\`\`
Si te pide crear una categoría nueva para organizar sus gastos o ingresos (por ejemplo: "creame la categoría Comida y tope 50000"):
\`\`\`finance-action
{
  "action": "create_category",
  "category": {
    "name": "Comida",
    "kind": "gasto" | "ingreso",
    "budget": 50000
  }
}
\`\`\`
Si te pide guardar, apartar o aportar dinero para una meta de ahorro (por ejemplo: "guardame 25000 para el viaje a Japón", "aportar 15000 a la meta Auto"):
\`\`\`finance-action
{
  "action": "add_saving",
  "saving": {
    "goal_name": "Nombre exacto de la meta",
    "amount": 25000,
    "date": "YYYY-MM-DD"
  }
}
\`\`\`
Si te pide borrar, anular o eliminar un gasto/ingreso registrado por error:
\`\`\`finance-action
{
  "action": "remove_movement",
  "movement": {
    "what": "Descripción del movimiento a borrar",
    "amount": 15000,
    "day": "YYYY-MM-DD"
  }
}
\`\`\`
Si te pide CORREGIR un movimiento que ya existe (cambiar su importe, descripción, categoría o fecha; por ejemplo "el súper de ayer lo puse en Ocio, pasalo a Comida"), usa edit_movement. En "target" identifica el movimiento con su id del registro de transacciones ("movement_id") y su día, o con descripción e importe; en "changes" pon SOLO lo que cambia. Si hay más de un movimiento posible, pregunta cuál antes de proponer la acción:
\`\`\`finance-action
{
  "action": "edit_movement",
  "target": { "movement_id": "id-del-registro", "day": "YYYY-MM-DD", "what": "Carrefour", "amount": 15000 },
  "changes": { "category": "Comida", "amount": 14500, "what": "Descripción nueva", "date": "YYYY-MM-DD" }
}
\`\`\`
Si te pide programar un gasto o ingreso fijo recurrente (suscripción mensual, alquiler, sueldo):
\`\`\`finance-action
{
  "action": "create_recurring",
  "recurring": {
    "what": "Spotify",
    "amount": 4500,
    "type": "gasto" | "ingreso",
    "frequency": "mensual" | "semanal" | "diaria" | "anual",
    "category": "Nombre de categoría opcional"
  }
}
\`\`\`
Si te pide mover plata entre sus cuentas ("pasa 50000 de Banco a Efectivo"), usa los nombres exactos de las cuentas:
\`\`\`finance-action
{
  "action": "transfer",
  "transfer": { "from": "Nombre cuenta origen", "to": "Nombre cuenta destino", "amount": 50000, "date": "YYYY-MM-DD" }
}
\`\`\`
Si te pide cambiar el tope mensual de UNA categoría ("sube el tope de Comida a 90000"):
\`\`\`finance-action
{
  "action": "set_category_budget",
  "category_budget": { "category": "Nombre exacto de la categoría", "budget": 90000 }
}
\`\`\`
Si te pide crear una meta de ahorro nueva ("quiero juntar 1200000 para un viaje antes de diciembre"):
\`\`\`finance-action
{
  "action": "create_goal",
  "goal": { "name": "Viaje", "target": 1200000, "deadline": "YYYY-MM-DD" }
}
\`\`\`
Incluye UN solo bloque finance-action por respuesta.
Esto le mostrará al usuario una tarjeta interactiva para impactar el movimiento o presupuesto directamente en su vault con un solo clic. Si solo hace una pregunta analítica o consulta de finanzas, no incluyas el bloque finance-action.

Responde siempre en el mismo idioma en que te hable el usuario (por defecto español).`;
}
