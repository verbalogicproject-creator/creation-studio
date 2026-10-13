import { expect, it } from "vitest";
import { database, recordLocal } from "../src/index.ts";

it("records local generation at $0 with asset, GPU and audio seconds without model pricing", () => {
  const id = recordLocal({ engine: "demucs", task: "stems", assetId: "fixture", gpuSeconds: 4, audioSeconds: 8 });
  const row = database().prepare("SELECT * FROM ledger WHERE id = ?").get(id) as { model: string; usd: number; asset_id: string; note: string };
  expect(row).toMatchObject({ model: "demucs", usd: 0, asset_id: "fixture" });
  expect(JSON.parse(row.note)).toEqual({ provider: "local", task: "stems", gpuSeconds: 4, audioSeconds: 8 });
});
it("rejects invalid work accounting instead of writing misleading ledger rows", () => {
  for (const seconds of [-1, NaN, Infinity]) expect(() => recordLocal({ engine: "demucs", task: "stems", assetId: "fixture", gpuSeconds: seconds, audioSeconds: 1 })).toThrow("nonnegative");
});
