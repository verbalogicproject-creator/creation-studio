import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "@creation-studio/synth";
vi.mock("../pages/Synth/session.ts", () => ({
  session: { stretchFallbacks: vi.fn(() => ({ count: 0, latest: [] })), open: vi.fn(async () => {}), openSong: vi.fn(async () => {}), stats: vi.fn(() => ({ latencyMs: 12.5, aheadMs: 20, underruns: 2, state: "ready" })), undo: vi.fn(), redo: vi.fn(), togglePlay: vi.fn(async () => {}), panic: vi.fn() },
  useSession: (key: string) => ({ title: "Test song", songId: "song-1", sampleRate: 48000, saveText: "Saved", notice: undefined })[key],
}));
vi.mock("./workspace.ts", async (importActual) => {
  const actual = await importActual<typeof import("./workspace.ts")>();
  return { ...actual, useWorkspace: (selector: (s: ReturnType<typeof actual.workspaceStore.getState>) => unknown) => selector(actual.workspaceStore.getState()) };
});
vi.mock("../pages/Synth/sounds.ts", async (importActual) => {
  const actual = await importActual<typeof import("../pages/Synth/sounds.ts")>();
  return { ...actual, useSounds: Object.assign((selector: (s: ReturnType<typeof actual.useSounds.getState>) => unknown) => selector(actual.useSounds.getState()), actual.useSounds) };
});
vi.mock("../pages/Synth/parts/TransportBar.tsx", () => ({ TransportBar: () => <div aria-label="Transport">Transport</div> }));
import Desk from "./Desk.tsx";
import { Browser, filterItems } from "./Browser.tsx";
import { Palette, filterCommands } from "./Palette.tsx";
import { ContextMenu } from "./ContextMenu.tsx";
import { StatusBar, hintOf } from "./StatusBar.tsx";
import { loadWorkspace, workspaceStore } from "./workspace.ts";
import { commandContext, runCommand } from "./commands.ts";
import { COMMANDS, WINDOWS } from "./registry.ts";
import { useSounds } from "../pages/Synth/sounds.ts";
import { MODULE_CATALOG } from "./catalog.ts";
import { session } from "../pages/Synth/session.ts";
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
beforeEach(() => { loadWorkspace(Workspace.parse({})); });
afterEach(() => { vi.unstubAllGlobals(); useSounds.setState({ list: [], status: "idle", error: undefined }); });
describe("the rendered desk shell (offline markup proof)", () => {
  it("opens every Windows menu item into a titled window, including File windows", () => {
    const context = commandContext(() => {}, () => {});
    const commands = COMMANDS.filter((c) => WINDOWS.some((w) => w.command === c.id && w.status !== "hidden"));
    const menu = html(<ContextMenu label="Windows" commands={commands} onRun={(id) => { runCommand(id, context); }} onClose={() => {}} />);
    const escaped = (text: string) => text.replace(/'/g, "&#x27;");
    for (const w of WINDOWS.filter((w) => w.status !== "hidden")) {
      expect(menu).toContain(escaped(w.title)); runCommand(w.command, context);
      const desk = html(<Desk onBack={() => {}} />);
      expect(desk).toContain(`aria-label="${escaped(w.title)} window"`); expect(desk).toContain(`<h1>${escaped(w.title)}</h1>`);
      // A planned window says when it is built; a built one shows its body instead of the placeholder.
      if (w.status === "planned") expect(desk).toContain(`Built in ${w.stage}`);
    }
    expect(html(<Desk onBack={() => {}} />)).not.toContain("Sing an idea");
  });
  it("keeps minimised windows in the window bar and does not dispose the session", () => {
    const id = workspaceStore.getState().open("mixer"); workspaceStore.getState().minimise(id);
    const markup = html(<Desk onBack={() => {}} />);
    expect(markup).toContain('data-hint="Restore the minimised window"'); expect(markup).toContain('hidden=""');
    expect(session.open).not.toHaveBeenCalled(); // SSR is inert; session.open is a mount effect.
  });
  it("lists every command and its key in the palette", () => {
    const markup = html(<Palette onRun={() => {}} onClose={() => {}} />);
    for (const command of COMMANDS) { expect(markup).toContain(`desk-command-${command.id}`); if (command.keys) expect(markup).toContain(command.keys); }
    expect(filterCommands("undo").map((c) => c.id)).toEqual(["edit.undo"]);
  });
  it("filters the browser's items and provides the Sounds empty state", () => {
    expect(filterItems([{ id: "a", name: "Acid", keywords: "lead" }, { id: "b", name: "Kick" }], " LEAD ").map((i) => i.id)).toEqual(["a"]);
    useSounds.setState({ status: "ready", list: [], error: undefined }); const markup = html(<Browser />);
    expect(markup).toContain("No Sounds found"); expect(markup).toContain("Try an instrument name or a shorter search."); expect(markup).toContain("Clear search");
    for (const section of ["Project", "Samples and packs", "Sounds", "Instruments and effects", "Generated takes"]) expect(markup).toContain(`<summary>${section}</summary>`);
  });
  it("catalogues every shipped descriptor, including instruments, effects and modulators", () => {
    expect(MODULE_CATALOG.length).toBeGreaterThanOrEqual(20);
    for (const category of ["instrument", "effect", "modulator"]) expect(MODULE_CATALOG.some((m) => m.category === category)).toBe(true);
  });
  it("shows real session stats and save state", () => {
    const markup = html(<StatusBar root={{ current: null }} />);
    expect(markup).toContain("48 kHz"); expect(markup).toContain("12.5 ms latency"); expect(markup).toContain("2 underruns"); expect(markup).toContain("Saved");
  });
  it("shows affected stretch clips and clears the warning when there are none", () => {
    vi.mocked(session.stretchFallbacks).mockReturnValueOnce({ count: 3, latest: [{ id: "b@0:0", blockId: "b", patternId: "p", reason: "capacity" }] });
    const markup = html(<StatusBar root={{ current: null }} />);
    expect(markup).toContain("3 stretched clips play");
    expect(markup).toContain("as tape:");
    expect(markup).toContain("too many at once");
    expect(markup).toContain("b (p): capacity");
    expect(html(<StatusBar root={{ current: null }} />)).not.toContain("as tape:");
    vi.mocked(session.stretchFallbacks).mockReturnValueOnce({ count: 1, latest: [{ id: "b@0:0", blockId: "b", patternId: "p", reason: "unavailable" }] });
    expect(html(<StatusBar root={{ current: null }} />)).toContain("stretching unavailable");
  });
  it("takes a hint from the nearest data-hint, with aria-label as the fallback", () => {
    class ElementDouble { constructor(readonly hint: string | null) {} closest(selector: string) { return selector === "[data-hint]" && this.hint !== null ? { getAttribute: () => this.hint } : selector === "[aria-label]" ? { getAttribute: () => "Tile windows" } : null; } }
    vi.stubGlobal("Element", ElementDouble);
    expect(hintOf(new ElementDouble("Snap window edges") as unknown as EventTarget)).toBe("Snap window edges");
    expect(hintOf(new ElementDouble(null) as unknown as EventTarget)).toBe("Tile windows");
  });
});
