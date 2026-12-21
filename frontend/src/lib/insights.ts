// What works for you, from your own data: on the training days with a record, how you slept and
// how much protein you ate the day before, against the days without one.

export interface TrainingDayFact {
  date: string;
  /** A record (best estimated 1RM, or most weight for some reps) that day. */
  record: boolean;
  /** From that morning's check-in. */
  sleep_h: number | null;
  /** Protein logged the day before. */
  protein: number | null;
}

export type InsightFactor = "sleep" | "protein";

export interface Insight {
  factor: InsightFactor;
  threshold: number;
  above: { days: number; records: number };
  below: { days: number; records: number };
  text: string;
}

export interface Insights {
  insights: Insight[];
  /** One sentence with every factor that matters, or null. */
  headline: string | null;
  /** What is missing to say something, per factor (0 when there is enough). */
  missing: Record<InsightFactor, number>;
}

/** Training days with the factor known before saying anything, and records among them. */
export const MIN_DAYS = 8;
const MIN_RECORDS = 3;
/** Each side of a threshold needs this many days, so one lucky day decides nothing. */
const MIN_SIDE = 3;
/** The record rate above the threshold must beat the one below by this much. */
const MIN_LIFT = 0.2;

const CANDIDATES: Record<InsightFactor, number[]> = {
  sleep: [6, 6.5, 7, 7.5, 8],
  protein: Array.from({ length: 20 }, (_, i) => 60 + i * 10),
};

const pct = (a: number, b: number) => `${Math.round((100 * a) / b)} %`;
const num = (n: number) => String(n).replace(".", ",");

function condition(factor: InsightFactor, t: number): string {
  return factor === "sleep" ? `duermes ${num(t)} h o más` : `el día antes comes ${t} g de proteína o más`;
}

function best(facts: TrainingDayFact[], factor: InsightFactor): Insight | null {
  const known = facts.filter((f) => (factor === "sleep" ? f.sleep_h : f.protein) !== null);
  let found: Insight | null = null;
  let bestLift = MIN_LIFT - 1e-9;
  for (const t of CANDIDATES[factor]) {
    const value = (f: TrainingDayFact) => (factor === "sleep" ? f.sleep_h : f.protein)!;
    const up = known.filter((f) => value(f) >= t);
    const down = known.filter((f) => value(f) < t);
    if (up.length < MIN_SIDE || down.length < MIN_SIDE) continue;
    const above = { days: up.length, records: up.filter((f) => f.record).length };
    const below = { days: down.length, records: down.filter((f) => f.record).length };
    const lift = above.records / above.days - below.records / below.days;
    if (lift > bestLift) {
      bestLift = lift;
      found = {
        factor,
        threshold: t,
        above,
        below,
        text:
          `Tus récords llegan cuando ${condition(factor, t)}: récord en ${above.records} de ${above.days} entrenamientos ` +
          `(${pct(above.records, above.days)}), frente a ${below.records} de ${below.days} (${pct(below.records, below.days)}) el resto.`,
      };
    }
  }
  return found;
}

export function findInsights(facts: TrainingDayFact[]): Insights {
  const insights: Insight[] = [];
  const missing = { sleep: 0, protein: 0 } as Record<InsightFactor, number>;
  for (const factor of ["sleep", "protein"] as const) {
    const known = facts.filter((f) => (factor === "sleep" ? f.sleep_h : f.protein) !== null);
    const records = known.filter((f) => f.record).length;
    if (known.length < MIN_DAYS || records < MIN_RECORDS) {
      missing[factor] = Math.max(MIN_DAYS - known.length, records < MIN_RECORDS ? 1 : 0);
      continue;
    }
    const found = best(facts, factor);
    if (found) insights.push(found);
  }
  const sleep = insights.find((i) => i.factor === "sleep");
  const protein = insights.find((i) => i.factor === "protein");
  const headline =
    sleep && protein
      ? `Tus récords llegan cuando duermes ${num(sleep.threshold)} h o más y comes ${protein.threshold} g de proteína o más el día antes.`
      : sleep
        ? `Tus récords llegan cuando ${condition("sleep", sleep.threshold)}.`
        : protein
          ? `Tus récords llegan cuando ${condition("protein", protein.threshold)}.`
          : null;
  return { insights, headline, missing };
}
