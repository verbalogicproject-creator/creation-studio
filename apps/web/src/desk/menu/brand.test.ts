import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_NAME, BRAND, THEME_COLOUR } from "../../brand.ts";

const web = join(import.meta.dirname, "../../..");
const index = readFileSync(join(web, "index.html"), "utf8");
const manifest = JSON.parse(readFileSync(join(web, "public/manifest.webmanifest"), "utf8")) as { name: string; theme_color: string; background_color: string; icons: { src: string }[] };

describe("the brand lives in one place", () => {
  it("points every role at a file in public/brand", () => {
    for (const [role, url] of Object.entries(BRAND)) { expect(url.startsWith("/brand/"), role).toBe(true); expect(existsSync(join(web, "public", url)), url).toBe(true); }
  });
  it("agrees with index.html and the manifest, so a swap is one change in three places the test checks", () => {
    expect(index).toContain(`<title>${APP_NAME}</title>`);
    expect(index).toContain(`href="${BRAND.faviconDark}"`); expect(index).toContain(`href="${BRAND.faviconLight}"`);
    expect(index).toMatch(/prefers-color-scheme: dark/); expect(index).toContain(`content="${THEME_COLOUR}"`);
    expect(manifest.name).toBe(APP_NAME); expect(manifest.theme_color).toBe(THEME_COLOUR);
    const icons = manifest.icons.map((i) => i.src);
    expect(icons).toEqual(expect.arrayContaining([BRAND.icon192, BRAND.icon512]));
  });
  it("ships the PNG icons at their sizes", () => {
    for (const [file, size] of [[BRAND.icon192, 192], [BRAND.icon512, 512]] as const) {
      const png = readFileSync(join(web, "public", file));
      expect(png.readUInt32BE(16)).toBe(size); expect(png.readUInt32BE(20)).toBe(size);
    }
  });
});
