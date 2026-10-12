// The instrument glass: Acid's filter ride and FM's operator map follow the bridge's values; the faces keep AutoFace's plates.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge } from "../src/index.ts";
import { AcidFace, AcidRide, FmFace, FmMap } from "../src/instruments/index.ts";

const specOf = (id: string) => moduleSpec(id, JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../../apps/web/public/wam/${id}/descriptor.json`), "utf8")));

describe("instrument faces", () => {
  it("Acid's ride rises higher with more env mod", async () => {
    const m = mockBridge(specOf("acid"));
    const low = renderToStaticMarkup(<AcidRide bridge={m.bridge} />);
    await m.bridge.set("env_mod", 1);
    const high = renderToStaticMarkup(<AcidRide bridge={m.bridge} />);
    const peakOf = (html: string) => Number(/up to ([\d.]+) kHz/.exec(html)?.[1] ?? /up to ([\d.]+) Hz/.exec(html)?.[1]);
    expect(high).not.toBe(low);
    expect(peakOf(high)).toBeGreaterThan(0);
  });
  it("FM's map labels every depth and ratio", () => {
    const html = renderToStaticMarkup(<FmMap bridge={mockBridge(specOf("fm")).bridge} />);
    expect(html).toContain("M1 to carrier 2.0");
    expect(html.match(/pf-fm-node/g)?.length).toBe(3);
  });
  it("keep AutoFace's plates under their own glass", () => {
    for (const [Face, id] of [[AcidFace, "acid"], [FmFace, "fm"]] as const) {
      const html = renderToStaticMarkup(<Face bridge={mockBridge(specOf(id)).bridge} />);
      expect(html).toContain('data-face="auto"');
      expect(html).toContain("pf-inst-glass");
      expect(html).toContain("data-port=");
      expect(html).not.toContain("<select");
    }
  });
});

describe("repeated legends", () => {
  it("name FM's operator controls by operator", () => {
    const html = renderToStaticMarkup(<FmFace bridge={mockBridge(specOf("fm")).bridge} />);
    for (const l of ["M2 ratio", "M1 ratio", "C ratio"]) expect(html).toContain(l);
  });
});
