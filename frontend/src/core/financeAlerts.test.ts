import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alertsToAnnounce, computeFinanceAlerts } from "./financeAlerts";
import { FinanceManager, GASTO } from "./financeManager";

describe("computeFinanceAlerts", () => {
  let dir: string;
  let fm: FinanceManager;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-finance-alerts-"));
    fm = new FinanceManager(dir);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("announces a recurring bill that is due tomorrow, and not one due in a week", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 900000 });
    fm.saveRecurrent({ type: GASTO, amount_cents: 1500, what: "Spotify", account_id: bank.id, rule: "monthly:23", start: "2026-01-01" });
    fm.saveRecurrent({ type: GASTO, amount_cents: 9900, what: "Gimnasio", account_id: bank.id, rule: "monthly:29", start: "2026-01-01" });

    const alerts = computeFinanceAlerts(fm, "2026-02-22");

    expect(alerts.map((a) => a.title)).toEqual(["Spotify vence mañana"]);
    expect(alerts[0]).toMatchObject({ kind: "due_soon", date: "2026-02-23" });
    expect(alerts[0]!.id).toContain("2026-02-23");
  });

  it("announces a credit card payment due today only when there is debt", () => {
    fm.createAccount("Visa", "tarjeta_credito", { initial_balance_cents: -45000, credit_limit_cents: 100000, due_day: 22 });
    fm.createAccount("Amex", "tarjeta_credito", { initial_balance_cents: 0, credit_limit_cents: 100000, due_day: 22 });

    const titles = computeFinanceAlerts(fm, "2026-02-22").map((a) => a.title);

    expect(titles).toEqual(["Pago Visa vence hoy"]);
  });

  it("warns when the projected balance goes negative within two weeks", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 1000 });
    fm.saveRecurrent({ type: GASTO, amount_cents: 5000, what: "Alquiler", account_id: bank.id, rule: "monthly:25", start: "2026-01-01" });

    const alerts = computeFinanceAlerts(fm, "2026-02-22");
    const negative = alerts.find((a) => a.kind === "negative_balance");

    expect(negative).toMatchObject({ date: "2026-02-25", title: "Tu saldo proyectado quedará en negativo" });
  });

  it("stays quiet when nothing is due and the balance holds", () => {
    fm.createAccount("Banco", "banco", { initial_balance_cents: 500000 });

    expect(computeFinanceAlerts(fm, "2026-02-22")).toEqual([]);
  });

  it("announces each alert once: ids already shown are skipped", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 900000 });
    fm.saveRecurrent({ type: GASTO, amount_cents: 1500, what: "Spotify", account_id: bank.id, rule: "monthly:23", start: "2026-01-01" });
    const alerts = computeFinanceAlerts(fm, "2026-02-22");

    expect(alertsToAnnounce(alerts, {})).toHaveLength(1);
    expect(alertsToAnnounce(alerts, { [alerts[0]!.id]: "2026-02-22" })).toEqual([]);
  });

  it("is silent while alerts are turned off and works again once they are back on", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 900000 });
    fm.saveRecurrent({ type: GASTO, amount_cents: 1500, what: "Spotify", account_id: bank.id, rule: "monthly:23", start: "2026-01-01" });
    expect(fm.alertsEnabled()).toBe(true);

    fm.setAlertsEnabled(false);
    expect(fm.alertsEnabled()).toBe(false);
    expect(computeFinanceAlerts(fm, "2026-02-22")).toEqual([]);

    fm.setAlertsEnabled(true);
    expect(computeFinanceAlerts(fm, "2026-02-22")).toHaveLength(1);
  });
});
