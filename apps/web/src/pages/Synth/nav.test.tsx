/// <reference types="node" />
// Portrait views scroll inside the nav; Sing and Wire stay pinned, every key keeps 44 px.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VIEWS, ViewNav } from "./parts/ViewNav.tsx";

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "synth.css"), "utf8");
// The stylesheet with its whitespace squeezed (however the bundler wrote it): "selector{a:b;c:d}".
const flat = css.replace(/\/\*[^]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;,])\s*/g, "$1");
const rule = (selector: string) => {
  const at = flat.indexOf(`${selector}{`);
  return at < 0 ? "" : flat.slice(at, flat.indexOf("}", at));
};
const TOUCH = 44, PINNED = 62, PINNED_GAP = 4, NAV_PAD = 8;
/** Does the row fit beside both pinned keys without scrolling? */
const fits = (width: number) => VIEWS.length * TOUCH <= width - NAV_PAD - 2 * (PINNED + PINNED_GAP);

describe("the view navigation", () => {
  const m = renderToStaticMarkup(<ViewNav view="mod" onView={() => undefined} onSing={() => undefined} />);
  it("has all views inside one scroller and Sing and Wire outside it", () => {
    const views = m.slice(m.indexOf('data-ctl="nav.views"'), m.indexOf('data-ctl="nav.sing"'));
    for (const v of VIEWS) expect(views).toContain(`data-ctl="nav.${v.id}"`);
    expect(views).not.toContain("nav.sing");
    expect(m.indexOf('data-ctl="nav.sing"')).toBeGreaterThan(m.indexOf('data-ctl="nav.views"'));
    expect(m.indexOf('data-ctl="wire.toggle"')).toBeGreaterThan(m.indexOf('data-ctl="nav.sing"'));
    expect(m.match(/data-ctl="nav\.[a-z]+"/g)).toHaveLength(VIEWS.length + 2);
    expect(m).toContain('aria-current="page"');
    expect(m).toContain('aria-label="Sing an idea"');
  });
  it("scrolls views at 360 and 412 px without reducing touch targets; all fit at 500 px", () => {
    expect(fits(360)).toBe(false);
    expect(fits(412)).toBe(false);
    expect(fits(500)).toBe(true);
    const scroller = rule(".cs-nav__views");
    expect(scroller).toMatch(/overflow-x:auto/);
    expect(scroller).toMatch(/min-width:0/); // so the nav cannot widen the page
    expect(scroller).toMatch(/local/); // the edge shadows that say there is more
    expect(scroller).toMatch(/scrollbar-width:none/);
  });
  it("keeps every key at 44 px or more, and the scrolling is for the portrait bar only (the rail and the desktop lay the views out as before)", () => {
    expect(rule(".cs-nav__views > .cs-nv")).toMatch(/flex:1 0 var\(--cs-touch\)/);
    expect(rule(".cs-nv")).toMatch(/min-width:var\(--cs-touch\)/);
    expect(flat.match(/\.cs-nav__views\{display:contents;?\}/g)).toHaveLength(2);
  });
});
