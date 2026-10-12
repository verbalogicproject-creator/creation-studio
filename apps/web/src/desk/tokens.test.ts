import fs from "node:fs";
import { describe, expect, it } from "vitest";
const css = fs.readFileSync(new URL("./desk.css", import.meta.url), "utf8");
const luminance = (hex: string) => {
  const rgb = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
};
describe("desk tokens", () => {
  it("imports only Plex Sans weights 400, 500 and 600, with tokens scoped to .desk", () => {
    expect([...css.matchAll(/@import "@fontsource\/ibm-plex-sans\/(\d+)\.css"/g)].map((m) => m[1])).toEqual(["400", "500", "600"]);
    expect(css).not.toContain(":root"); expect(css).not.toMatch(/(^|\n)(body|html)\s*[{,]/);
    for (const name of ["bench", "face", "well", "paper", "etched", "pulse", "pitch", "fault", "depth-rest", "depth-focus", "depth-drag"]) expect(css).toContain(`--${name}:`);
    for (const size of [11, 12, 13, 18, 24]) expect(css).toContain(`${size}px;`);
    expect(css).toContain("font-variant-numeric: tabular-nums"); expect(css).toContain(".desk :focus-visible"); expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
  });
  it("meets 4.5:1 for all desk text colours on its darkest and lightest text surfaces", () => {
    for (const text of ["#E8ECEB", "#BCC4C7", "#E9BD67", "#8EB9D4", "#F1A091"]) for (const background of ["#292D30", "#3A3F43", "#22272B"]) {
      const ratio = (luminance(text) + 0.05) / (luminance(background) + 0.05);
      expect(ratio, `${text} on ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
