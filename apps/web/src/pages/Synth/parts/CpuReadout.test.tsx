import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CpuMeter } from "./CpuReadout.tsx";
const cpu = { load: 0.25, loadPeak: 0.7, ringMs: 198.4, underruns: 3 };
describe("transport and desk CPU readout", () => {
  it("shows real load, peak tick and separate phone budget with focus and hover detail", () => {
    const html = renderToStaticMarkup(<CpuMeter cpu={cpu} budget={9} />);
    expect(html).toContain('data-state="normal"');
    expect(html).toContain("25.0 %");
    expect(html).toContain("width:25%");
    expect(html).toContain("left:70%");
    expect(html).toContain("198.4 milliseconds");
    expect(html).toContain("3 underruns");
    expect(html).toContain("Descriptor budget 9.0 % of a phone core");
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="tooltip"');
    expect(html).not.toContain("·");
  });
  it("turns fault above 80 percent or for a fresh underrun, not historical underruns", () => {
    for (const [load, fresh, state] of [[0.8, false, "normal"], [0.81, false, "fault"], [0.25, true, "fault"], [0.25, false, "normal"]] as const) {
      expect(renderToStaticMarkup(<CpuMeter cpu={{ ...cpu, load }} freshUnderrun={fresh} />)).toContain(`data-state="${state}"`);
    }
  });
  it("shows unavailable before audio starts, and clamps bars without hiding overload numbers", () => {
    expect(renderToStaticMarkup(<CpuMeter />)).toContain('data-state="unavailable"');
    const html = renderToStaticMarkup(<CpuMeter cpu={{ ...cpu, load: 1.5, loadPeak: 2 }} />);
    expect(html).toContain("150.0 %");
    expect(html).toContain("width:100%");
    expect(html).toContain("left:100%");
  });
});
