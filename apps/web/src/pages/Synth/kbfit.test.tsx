// INV-036: the fit lamp's states render, say the numbers in words, and appear only on the bass track of a song that has a kick.
import { fitFromPower } from "@creation-studio/synth";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { fetchFit, hasFit, lampOf, lampText, type FitReading } from "./kbfit.ts";
import { FitLampView } from "./parts/FitLamp.tsx";
import { psyTemplate } from "./template.ts";

const reading = (kick: number[], bass: number[], source: FitReading["source"] = "offline"): FitReading => ({ fit: fitFromPower(kick, bass, 10), source });
const clean = reading([0, 4, 0.001, 0, 0, 0], [0, 0, 0, 0, 1, 1]);
const tight = reading([0, 4, 3, 2, 1, 0.5, 0.01, 0, 0, 0], [0, 0, 0, 0.05, 0.05, 0.05, 0.05, 0, 0, 0]);
const muddy = reading([0, 4, 3, 2, 1, 0.5, 0.01, 0, 0, 0], [0, 0, 0, 3, 3, 3, 3, 0, 0, 0], "live");

describe("the fit lamp", () => {
  it("renders every state with its own word and shape class", () => {
    const html = (r: FitReading | undefined) => renderToStaticMarkup(<FitLampView reading={r} />);
    expect(html(clean)).toContain("cs-fit--clean");
    expect(html(clean)).toContain(">Clean<");
    expect(html(tight)).toContain("cs-fit--tight");
    expect(html(tight)).toContain(">Tight<");
    expect(html(muddy)).toContain("cs-fit--muddy");
    expect(html(muddy)).toContain(">Muddy<");
    expect(html(undefined)).toContain("cs-fit--unknown");
    expect(html(reading([0, 0], [0, 0]))).toContain("No reading");
  });
  it("is focusable and explains itself in words, with the fixes only for a clash", () => {
    const m = renderToStaticMarkup(<FitLampView reading={muddy} />);
    expect(m).toContain('tabindex="0"');
    expect(m).toContain("kick&#x27;s tail lasts");
    expect(m).toContain("Usual fixes: Shorten the kick&#x27;s decay.");
    expect(m).toContain("sidechain");
    expect(m).toContain("live");
    expect(renderToStaticMarkup(<FitLampView reading={clean} />)).not.toContain("Usual fixes");
  });
  it("says where the numbers come from", () => {
    expect(lampText(lampOf(muddy))).toContain("live from what is playing");
    expect(lampText(lampOf(clean))).toContain("rendered bar of the saved song");
  });
  it("belongs to the bass track of a song that has a kick", () => {
    const s = psyTemplate();
    expect(hasFit(s, "bass")).toBe(true);
    expect(hasFit(s, "kick")).toBe(false);
    expect(hasFit({ ...s, channels: s.channels.filter((c) => c.id !== "kick") }, "bass")).toBe(false);
  });
  it("reads the server's answer and gives nothing on a refusal or no network", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ fit: clean.fit }), { status: 200 })) as unknown as typeof fetch;
    expect((await fetchFit("song-1", ok))?.verdict).toBe("clean");
    expect(await fetchFit("song-1", (async () => new Response("{}", { status: 422 })) as unknown as typeof fetch)).toBeUndefined();
    expect(await fetchFit("song-1", (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBeUndefined();
  });
});
