// Estimates read existing rates; no provider call is made.
import { describe, expect, it, vi } from "vitest";
import { embeddingUsd, tokenUsd } from "@creation-studio/core";
import { TEXT_MODEL } from "@creation-studio/prompt";

vi.mock("../src/jobs.ts", () => ({ startJob: vi.fn(), jobStream: vi.fn() }));
vi.mock("../src/realtime.ts", () => ({ realtimeSocket: () => ({}) }));
const { app } = await import("../src/app.ts");
const estimate = (body: object) => app.request("/api/estimate", {
  method: "POST", headers: { host: "127.0.0.1:5174", "content-type": "application/json" }, body: JSON.stringify(body),
}, { incoming: { socket: { remoteAddress: "127.0.0.1" } } });

describe("action cost estimates", () => {
  it("prices search using the same text token allowance as semantic search", async () => {
    const text = "rolling drums";
    const res = await estimate({ operation: "search", text });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ calls: 1, model: "gemini-embedding-2", usd: embeddingUsd("gemini-embedding-2", { textTokens: Math.ceil(text.length / 3) + 10 }), unknownPrice: false });
  });
  it("prices prompt writing from the configured text model with an output allowance", async () => {
    const text = "A warm morning bed";
    const res = await estimate({ operation: "prompt", text });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ calls: 1, model: TEXT_MODEL, usd: tokenUsd(TEXT_MODEL, { input: Math.ceil(text.length / 3) + 1000, output: 8000 }), unknownPrice: false });
  });
  it("preserves Lyria estimates", async () => {
    const res = await estimate({ model: "lyria-3-clip-preview", takes: 2 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ calls: 2, model: "lyria-3-clip-preview", unknownPrice: false });
  });
});
