import { afterAll, describe, expect, it, vi } from "vitest";
// Fake settlements must not share their positive ledger rows with other zero-budget tests.
const ledgerDir = vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  return process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-ledger-test-"));
});
import fs from "node:fs";
afterAll(async () => fs.rmSync(await ledgerDir, { recursive: true, force: true }));
import { billedCall, cached, database, embeddingUsd, imageUsd, rate, spentToday, tokenUsd, usageOf } from "@creation-studio/core";
import { renderRealtime } from "@creation-studio/labs";

const lastRow = () => database().prepare("SELECT model, usd, asset_id, note FROM ledger ORDER BY id DESC LIMIT 1").get() as { model: string; usd: number; asset_id: string | null; note: string };

describe("prices", () => {
  it("resolves ids, dated suffixes and dated rates", () => {
    expect(rate("models/gemini-3.8-flash")?.inPerM).toBe(0.75);
    expect(rate("gemini-3.8-flash", new Date("2027-01-02"))?.inPerM).toBe(1.5);
    expect(rate("gpt-4o-mini-tts-2025-12-15")?.outPerM).toBe(12);
    expect(rate("some-new-model")).toBeNull();
    expect(tokenUsd("gemini-3.8-flash", { input: 1e6, output: 1e6 })).toBeCloseTo(4.5);
    expect(tokenUsd("unknown", { input: 1 })).toBeNull();
  });
  it("prices images by size (a 2K Flash image is not the 1K price)", () => {
    expect(imageUsd("gemini-3.1-flash-image", "2K")).toBe(0.101);
    expect(imageUsd("gemini-3.1-flash-image", "1K", 2)).toBeCloseTo(0.134);
    expect(imageUsd("gemini-3.1-flash-image", "8K")).toBeNull();
    expect(embeddingUsd("gemini-embedding-2", { audioSeconds: 100 })).toBeCloseTo(0.016);
  });
  it("reads usage from Interactions and generateContent responses", () => {
    expect(usageOf({ usage: { total_input_tokens: 10, total_output_tokens: 5 } })).toEqual({ input: 10, output: 5 });
    expect(usageOf({ usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 2 } })).toEqual({ input: 7, output: 5 });
    expect(usageOf({})).toBeNull();
  });
});

describe("billedCall", () => {
  // vitest runs with STUDIO_DAILY_USD=0: any call that reserves money is over the cap.
  it("refuses an unknown price unless explicitly allowed", async () => {
    let called = false;
    await expect(billedCall({ model: "mystery-model", usd: null }, async () => (called = true))).rejects.toThrow(/price of mystery-model is unknown/);
    expect(called).toBe(false);
    await billedCall({ model: "mystery-model", usd: null, allowUnknownPrice: true, note: "consented" }, async () => "ok");
    expect(lastRow()).toMatchObject({ model: "mystery-model", usd: 0, note: "consented (price unknown)" });
  });
  it("refuses a call over the daily cap before making it", async () => {
    let called = false;
    await expect(billedCall({ model: "gemini-3.8-flash", usd: 0.01 }, async () => (called = true))).rejects.toThrow(/budget/);
    expect(called).toBe(false);
  });
  it("keeps an uncertain charge on a server error, drops it on a 4xx refusal", async () => {
    await expect(billedCall({ model: "gemini-3.8-flash", usd: 0 }, async () => { throw Object.assign(new Error("boom"), { status: 503 }); })).rejects.toThrow("boom");
    expect(lastRow().note).toMatch(/failed, charge uncertain: boom/);
    await expect(billedCall({ model: "gemini-3.8-flash", usd: 0 }, async () => { throw Object.assign(new Error("blocked"), { status: 400 }); })).rejects.toThrow("blocked");
    expect(lastRow()).toMatchObject({ usd: 0 });
    expect(lastRow().note).toMatch(/refused \(400\), not billed/);
  });
  it("settles the reservation to the actual cost and asset", async () => {
    const before = spentToday();
    await billedCall({ model: "gemini-3.8-flash", usd: 0, note: "judge x" }, async () => ({ id: "asset-1" }), (r) => ({ usd: 0.0012, assetId: r.id }));
    expect(lastRow()).toMatchObject({ usd: 0.0012, asset_id: "asset-1", note: "judge x" });
    expect(spentToday()).toBeCloseTo(before + 0.0012);
  });
});

describe("cache", () => {
  it("computes once per key", async () => {
    let n = 0;
    const f = () => cached(["judge-test", "take-1", "brief"], async () => ({ score: ++n }));
    expect(await f()).toEqual({ score: 1 });
    expect(await f()).toEqual({ score: 1 });
    expect(await cached(["judge-test", "take-1", "other brief"], async () => ({ score: ++n }))).toEqual({ score: 2 });
  });
});

describe("RealTime", () => {
  it("needs explicit confirmation and a sane length before any network call", async () => {
    await expect(renderRealtime({ prompts: [{ text: "pad", weight: 1 }], seconds: 10 })).rejects.toThrow(/confirm/);
    await expect(renderRealtime({ prompts: [{ text: "pad", weight: 1 }], seconds: 10_000, confirmed: true })).rejects.toThrow(/limited/);
  });
});
