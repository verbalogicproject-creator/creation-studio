// Every paid call is written here first; generation refuses to run past the daily cap.
import { budget } from "./config.ts";
import { database } from "./db.ts";
import { modelInfo } from "./models.ts";

export type Estimate = { calls: number; usd: number; model: string; unknownPrice: boolean };

export function estimate(model: string, calls = 1): Estimate {
  const m = modelInfo(model);
  return { calls, model, usd: (m.usdPerCall ?? 0) * calls, unknownPrice: m.usdPerCall === null };
}

const today = () => new Date().toISOString().slice(0, 10);

export function spentToday(): number {
  const row = database().prepare("SELECT COALESCE(SUM(usd), 0) AS s FROM ledger WHERE substr(at, 1, 10) = ?").get(today()) as { s: number };
  return row.s;
}

export function spentTotal(): number {
  return (database().prepare("SELECT COALESCE(SUM(usd), 0) AS s FROM ledger").get() as { s: number }).s;
}

/** Throws with a plain explanation if the call would cross today's cap. */
export function assertBudget(e: Estimate) {
  const left = budget.dailyUsd - spentToday();
  if (e.usd > left + 1e-9) {
    throw new Error(
      `This needs $${e.usd.toFixed(2)} but only $${Math.max(left, 0).toFixed(2)} of today's $${budget.dailyUsd.toFixed(2)} budget is left. Raise STUDIO_DAILY_USD or try tomorrow.`,
    );
  }
}

export function record(model: string, usd: number, assetId?: string, note?: string) {
  database().prepare("INSERT INTO ledger (at, model, usd, asset_id, note) VALUES (?, ?, ?, ?, ?)").run(new Date().toISOString(), model, usd, assetId ?? null, note ?? null);
}

export function ledgerSummary() {
  const byDay = database().prepare("SELECT substr(at, 1, 10) AS day, ROUND(SUM(usd), 4) AS usd, COUNT(*) AS calls FROM ledger GROUP BY day ORDER BY day DESC LIMIT 30").all();
  const byModel = database().prepare("SELECT model, ROUND(SUM(usd), 4) AS usd, COUNT(*) AS calls FROM ledger GROUP BY model ORDER BY usd DESC").all();
  return { today: spentToday(), total: spentTotal(), dailyCap: budget.dailyUsd, byDay, byModel };
}
