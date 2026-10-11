import { afterEach, describe, expect, it, vi } from "vitest";
import { api, AssetInUseError, estimatedMoney } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("billing and deletion client", () => {
  it("requests action estimates with a POST and no paid operation", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ calls: 1, usd: 0.0043 })));
    vi.stubGlobal("fetch", fetch);
    await api.estimateAction("prompt", "rolling drums", "my-pack");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/estimate", expect.objectContaining({ method: "POST", body: JSON.stringify({ operation: "prompt", text: "rolling drums", pack: "my-pack" }) }));
  });

  it("retains the reference list from deletion conflicts", async () => {
    const refs = [{ kind: "song", id: "song-1", label: "Psy roll" }];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "in_use", refs }), { status: 409 })));
    await expect(api.remove("take-1")).rejects.toMatchObject({ name: "AssetInUseError", refs });
    await expect(api.remove("take-1")).rejects.toBeInstanceOf(AssetInUseError);
  });

  it("keeps small estimated amounts visible", () => {
    expect(estimatedMoney(0.0043)).toBe("$0.0043");
    expect(estimatedMoney(0.000002)).toBe("<$0.0001");
    expect(estimatedMoney(0.12)).toBe("$0.12");
  });
});
