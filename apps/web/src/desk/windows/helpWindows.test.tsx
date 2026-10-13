import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { COMMANDS } from "../registry.ts";
import { ShortcutsWindow, WhatsNewWindow, shortcutRows } from "./helpWindows.tsx";
import { AboutWindow } from "./AboutWindow.tsx";
import { BRAND } from "../../brand.ts";
import { LICENCES, versionLine } from "../menu/about.ts";

describe("the Help windows", () => {
  it("lists every bound key from the registry, and the editor's own keys apart", () => {
    const html = renderToStaticMarkup(<ShortcutsWindow />);
    for (const c of COMMANDS.filter((c) => c.keys)) expect(html, c.id).toContain(c.keys!);
    expect(shortcutRows().editor.map((r) => r.keys)).toEqual(["Ctrl+X", "Ctrl+C", "Ctrl+V", "Ctrl+A"]);
  });
  it("shows the emblem, the version and the licence notices in About", () => {
    const html = renderToStaticMarkup(<AboutWindow version="1.2.3 (abcdef0)" />);
    expect(html).toContain(BRAND.emblem); expect(html).toContain("1.2.3 (abcdef0)");
    for (const l of LICENCES) expect(html).toContain(l.name);
    for (const name of ["Faust", "SADIE II", "Signalsmith Stretch", "MiniMax-Music3"]) expect(html).toContain(name);
  });
  it("says a development build when the build gave no version, and shortens a hash to seven characters", () => {
    expect(versionLine({})).toBe("development build");
    expect(versionLine({ VITE_APP_VERSION: "0.4.0", VITE_GIT_HASH: "a17a4f3d9e" })).toBe("0.4.0 (a17a4f3)");
    expect(versionLine({ VITE_GIT_HASH: "a17a4f3d9e" })).toBe("development build (a17a4f3)");
  });
  it("shows the news", () => { expect(renderToStaticMarkup(<WhatsNewWindow />)).toContain("Fractal Creation Studio"); });
});
