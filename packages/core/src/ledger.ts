// Every paid call goes through here: billedCall() reserves the cost before the request,
// settles the actual cost after, and refuses calls whose price is unknown or that would
// cross the daily cap.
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

/** Throws with a plain explanation if the call would cross today's cap or its price is unknown. */
export function assertBudget(e: Estimate, opts: { allowUnknownPrice?: boolean } = {}) {
  if (e.unknownPrice && !opts.allowUnknownPrice) {
    throw new Error(`The price of ${e.model} is unknown, so it was not called. Add its price (packages/core/src/prices.ts or models.ts), or confirm this call explicitly.`);
  }
  const left = budget.dailyUsd - spentToday();
  if (e.usd > left + 1e-9) {
    throw new Error(
      `This needs $${e.usd.toFixed(2)} but only $${Math.max(left, 0).toFixed(2)} of today's $${budget.dailyUsd.toFixed(2)} budget is left. Raise STUDIO_DAILY_USD or try tomorrow.`,
    );
  }
}

export function record(model: string, usd: number, assetId?: string, note?: string): number {
  const r = database().prepare("INSERT INTO ledger (at, model, usd, asset_id, note) VALUES (?, ?, ?, ?, ?)").run(new Date().toISOString(), model, usd, assetId ?? null, note ?? null);
  return Number(r.lastInsertRowid);
}

export type Bill = {
  model: string;
  /** The most this call should cost; null when the price is unknown. */
  usd: number | null;
  note?: string;
  assetId?: string;
  /** Only for calls the user explicitly confirmed (RealTime has no published price). */
  allowUnknownPrice?: boolean;
};

export type Settled = { usd?: number | null; assetId?: string; note?: string };

/**
 * Make a paid call. The cost is reserved in the ledger before the request, so the daily cap
 * holds even while calls are in flight, then settled to the actual cost (from the response's
 * token usage) when known. A failed call keeps its reservation, because the provider may
 * still have charged it, unless it was refused with a 4xx, which isn't billed.
 */
export async function billedCall<T>(bill: Bill, call: () => Promise<T>, settle?: (result: T) => Settled): Promise<T> {
  assertBudget({ calls: 1, usd: bill.usd ?? 0, model: bill.model, unknownPrice: bill.usd === null }, { allowUnknownPrice: bill.allowUnknownPrice });
  const note = bill.note ?? "";
  const unknown = bill.usd === null ? " (price unknown)" : "";
  const id = record(bill.model, bill.usd ?? 0, bill.assetId, `[reserved] ${note}`.trim());
  const update = database().prepare("UPDATE ledger SET usd = ?, asset_id = COALESCE(?, asset_id), note = ? WHERE id = ?");
  try {
    const result = await call();
    const s = settle?.(result) ?? {};
    update.run(s.usd ?? bill.usd ?? 0, s.assetId ?? null, `${s.note ?? note}${unknown}`.trim(), id);
    return result;
  } catch (err) {
    const e = err as { status?: number; message?: string };
    const refused = typeof e.status === "number" && e.status >= 400 && e.status < 500;
    // A call that was billed but failed afterwards (a 200 with an unusable answer) settles to what it actually cost.
    const settled = (err as { settledUsd?: number }).settledUsd;
    update.run(typeof settled === "number" ? settled : refused ? 0 : bill.usd ?? 0, null, `${note} ${typeof settled === "number" ? "failed after a billed reply, settled to its usage" : refused ? `refused (${e.status}), not billed` : "failed, charge uncertain"}: ${String(e.message ?? err).slice(0, 120)}${unknown}`.trim(), id);
    throw err;
  }
}

export function ledgerSummary() {
  const byDay = database().prepare("SELECT substr(at, 1, 10) AS day, ROUND(SUM(usd), 4) AS usd, COUNT(*) AS calls FROM ledger GROUP BY day ORDER BY day DESC LIMIT 30").all();
  const byModel = database().prepare("SELECT model, ROUND(SUM(usd), 4) AS usd, COUNT(*) AS calls FROM ledger GROUP BY model ORDER BY usd DESC").all();
  return { today: spentToday(), total: spentTotal(), dailyCap: budget.dailyUsd, byDay, byModel };
}
