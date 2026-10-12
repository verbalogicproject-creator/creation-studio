import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge } from "../src/bridge.ts";
import { FmFace } from "../src/instruments/fm/index.ts";
import { beginLinkDrag, linkAppearance, linkNudge, linkValueFromDrag, nudgeLink } from "../src/instruments/fm/link-map.ts";

const spec = moduleSpec("fm", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/fm/descriptor.json"), "utf8")));
const ports = (html: string) => [...html.matchAll(/data-port="[^"]+#([^"]+)"/g)].map((match) => match[1]!);

describe("the FM instrument face", () => {
  it("renders the operator map, its selected envelope, and the FM deck", () => {
    const html = renderToStaticMarkup(<FmFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain('data-face="fm"');
    expect(html).toContain('data-operators="3"');
    expect(html.match(/pf-fm-link-hit/g)?.length).toBe(4);
    expect(html.match(/pf-fm-operator-body/g)?.length).toBe(3);
    expect(html.match(/pf-env-handle/g)?.length).toBe(3);
    expect(html).toContain("Modulates M1 and C");
  });

  it("only names real parameters as ports and keeps the family text rules", () => {
    const html = renderToStaticMarkup(<FmFace bridge={mockBridge(spec).bridge} />);
    const known = new Set(spec.params.map((param) => param.name));
    expect(ports(html)).not.toHaveLength(0);
    expect(ports(html).every((param) => known.has(param))).toBe(true);
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
    expect(html).not.toContain(">VOICE<");
  });
});

describe("FM link-map gestures", () => {
  it("maps coarse and fine drags and visual depth without leaving the valid range", () => {
    expect(linkValueFromDrag(2, 100, 40, 10)).toBe(7);
    expect(linkValueFromDrag(2, 100, -1000, 10)).toBe(10);
    expect(linkValueFromDrag(2, 100, 40, 10, true)).toBeCloseTo(2.5);
    expect(linkNudge(.99, 1, 1)).toBe(1);
    expect(linkAppearance(5, 10)).toEqual({ strokeWidth: 4.2, opacity: .675 });
  });

  it("commits one undo for a link drag, cancels cleanly, and nudges once", async () => {
    const m = mockBridge(spec);
    const drag = beginLinkDrag(m.bridge, "m1_index", 10, 100);
    drag.move(80);
    drag.move(60);
    await drag.commit();
    expect(m.undoSteps()).toBe(1);
    expect(m.bridge.get("m1_index").base).toBeGreaterThan(2);

    const cancelled = beginLinkDrag(m.bridge, "m1_index", 10, 100);
    cancelled.move(10);
    cancelled.cancel();
    expect(m.undoSteps()).toBe(1);

    await nudgeLink(m.bridge, "m1_index", 10, 1);
    expect(m.undoSteps()).toBe(2);
  });
});
