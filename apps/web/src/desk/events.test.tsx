// This repository's offline handler harness; DOM focus and pointer capture need Chrome.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("react", async (importActual) => {
  const actual = await importActual<typeof import("react")>();
  const { hooks } = await import("../pages/page-test-support.ts");
  return { ...actual, ...hooks };
});
vi.mock("./copilot/localModel.ts", () => ({ useLocalHealth: () => ({ state: "off", start: "~/Desktop/codex/my_project/ai-llm/scripts/serve-qwen.sh iq4" }) }));
vi.mock("../pages/Synth/session.ts", () => ({ session: { stretchFallbacks: vi.fn(() => ({ count: 0, latest: [] })), stats: vi.fn(() => ({ latencyMs: 10, underruns: 0 })), openSong: vi.fn(async () => {}), undo: vi.fn(), redo: vi.fn(), panic: vi.fn(), togglePlay: vi.fn(async () => {}) }, useSession: (key: string) => key === "sampleRate" ? 48000 : "Saved" }));
vi.mock("./workspace.ts", async (importActual) => {
  const actual = await importActual<typeof import("./workspace.ts")>();
  return { ...actual, useWorkspace: (selector: (s: ReturnType<typeof actual.workspaceStore.getState>) => unknown) => selector(actual.workspaceStore.getState()) };
});
vi.mock("../pages/Synth/sounds.ts", async (importActual) => {
  const actual = await importActual<typeof import("../pages/Synth/sounds.ts")>();
  return { ...actual, useSounds: Object.assign((selector: (s: ReturnType<typeof actual.useSounds.getState>) => unknown) => selector(actual.useSounds.getState()), actual.useSounds), loadSounds: vi.fn(async () => {}) };
});
vi.mock("../pages/Synth/modules.ts", async (importActual) => {
  const actual = await importActual<typeof import("../pages/Synth/modules.ts")>();
  return { ...actual, useModules: (selector: (s: ReturnType<typeof actual.useModules.getState>) => unknown) => selector(actual.useModules.getState()), loadModuleFacts: vi.fn(async () => {}) };
});
vi.mock("../pages/Synth/samples.ts", async (importActual) => {
  const actual = await importActual<typeof import("../pages/Synth/samples.ts")>();
  return { ...actual, useSamples: (selector: (s: ReturnType<typeof actual.useSamples.getState>) => unknown) => selector(actual.useSamples.getState()) };
});
vi.mock("./performance/controller.ts", async (importActual) => {
  const actual = await importActual<typeof import("./performance/controller.ts")>();
  return { ...actual, usePerformance: Object.assign((selector: (s: ReturnType<typeof actual.usePerformance.getState>) => unknown) => selector(actual.usePerformance.getState()), actual.usePerformance) };
});
vi.mock("../pages/Synth/midilearn.ts", async (importActual) => {
  const actual = await importActual<typeof import("../pages/Synth/midilearn.ts")>();
  return { ...actual, useMidiLearn: Object.assign((selector: (s: ReturnType<typeof actual.useMidiLearn.getState>) => unknown) => selector(actual.useMidiLearn.getState()), actual.useMidiLearn) };
});
import { elements, renderPage, resetPage } from "../pages/page-test-support.ts";
import { Palette } from "./Palette.tsx";
import { Browser, BrowserItems, writeDrag } from "./Browser.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { COMMANDS, DRAG_MIME } from "./registry.ts";
import { session } from "../pages/Synth/session.ts";
import { commandContext, runCommand } from "./commands.ts";
import { workspaceStore } from "./workspace.ts";
import { Sound } from "@creation-studio/synth";
import { synthStore } from "../pages/Synth/store.ts";
import { useSounds } from "../pages/Synth/sounds.ts";
const inputOf = (tree: ReturnType<typeof renderPage>) => elements(tree).find((e) => e.type === "input")!;
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("window", globalThis); });
afterEach(() => { resetPage(); vi.useRealTimers(); vi.unstubAllGlobals(); useSounds.setState({ list: [], status: "idle", error: undefined }); });

describe("palette handlers", () => {
  it("lists every command, filters with typing, navigates with arrows and runs with Enter", () => {
    const close = vi.fn(); const run = vi.fn((id: string) => { runCommand(id, commandContext(() => {}, () => {})); });
    // Invoke the component so the repository harness controls its hooks.
    const render = () => renderPage(() => Palette({ onRun: run, onClose: close }));
    expect(elements(render()).filter((e) => e.props.role === "option")).toHaveLength(COMMANDS.length);
    inputOf(render()).props.onChange({ target: { value: "Channel rack" } });
    const tree = render(); expect(elements(tree).filter((e) => e.props.role === "option")).toHaveLength(1);
    const dialog = elements(tree).find((e) => e.props.role === "dialog")!;
    dialog.props.onKeyDown({ key: "ArrowDown", preventDefault: vi.fn(), stopPropagation: vi.fn() });
    dialog.props.onKeyDown({ key: "Enter", preventDefault: vi.fn(), stopPropagation: vi.fn() });
    expect(run).toHaveBeenCalledWith("window.rack"); expect(close).toHaveBeenCalledOnce(); expect(workspaceStore.getState().windows.some((w) => w.type === "rack")).toBe(true);
  });
  it("closes on Esc without executing a command", () => {
    const close = vi.fn(), run = vi.fn(); const tree = renderPage(() => Palette({ onRun: run, onClose: close }));
    elements(tree).find((e) => e.props.role === "dialog")!.props.onKeyDown({ key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() });
    expect(close).toHaveBeenCalledOnce(); expect(run).not.toHaveBeenCalled();
  });
});

describe("browser handlers", () => {
  it("filters live Sounds, shows the specified empty state and clears search, with only read requests", async () => {
    useSounds.setState({ list: [Sound.parse({ schemaVersion: 1, id: "acid-sound", name: "Acid lead", module: { id: "acid", version: "1.0.0" }, params: {}, tags: ["lead"], origin: "factory", created: "2026-10-11T00:00:00.000Z" })], status: "ready", error: undefined });
    const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify(url === "/api/packs" ? { packs: [], roots: [] } : url.startsWith("/kits/") ? { pads: [] } : []), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetcher);
    const render = () => renderPage(Browser);
    expect(renderToStaticMarkup(render())).toContain("Acid lead");
    inputOf(render()).props.onChange({ target: { value: "missing" } });
    const tree = render(); expect(renderToStaticMarkup(tree)).toContain("No Sounds match “missing”");
    const clear = elements(tree).find((e) => e.type === "button" && e.props.children === "Clear search")!; clear.props.onClick();
    expect(renderToStaticMarkup(render())).toContain("Acid lead");
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(5));
    for (const call of fetcher.mock.calls) expect(call[0]).toMatch(/^\/(api\/(songs|assets|packs)|kits\/)/);
  });
  it("opens a song through the session and carries the typed drag MIME", () => {
    const tree = BrowserItems({ items: [{ id: "song-a", name: "Song A", onOpen: () => { void session.openSong("song-a"); } }] });
    elements(tree).find((e) => e.type === "button")!.props.onClick(); expect(session.openSong).toHaveBeenCalledWith("song-a");
    const dataTransfer = { setData: vi.fn(), effectAllowed: "" };
    writeDrag({ dataTransfer } as unknown as React.DragEvent, { kind: "sound", sound: "s", module: "acid" });
    expect(dataTransfer.setData).toHaveBeenCalledWith(DRAG_MIME, JSON.stringify({ kind: "sound", sound: "s", module: "acid" })); expect(dataTransfer.effectAllowed).toBe("copy");
  });
});

describe("status handlers", () => {
  it("shows the hovered data-hint and polls at most four times per second, stopping on unmount", () => {
    vi.useFakeTimers();
    class Control { closest(selector: string) { return selector === "[data-hint]" ? { getAttribute: () => "Snap within 8 px" } : null; } }
    vi.stubGlobal("Element", Control);
    const listeners = new Map<string, EventListener>();
    const root = { current: { addEventListener: (type: string, fn: EventListener) => listeners.set(type, fn), removeEventListener: (type: string) => listeners.delete(type) } as unknown as HTMLElement };
    const render = () => renderPage(() => StatusBar({ root })); render();
    const lamp = elements(render()).find((e) => e.type === "button" && e.props["aria-label"] === "Local model: off")!;
    lamp.props.onClick();
    expect(workspaceStore.getState().windows.some((w) => w.type === "copilot")).toBe(true);
    expect(synthStore.getState().notice).toContain("serve-qwen.sh iq4");
    listeners.get("pointerover")!({ target: new Control() } as unknown as Event);
    expect(renderToStaticMarkup(render())).toContain("Snap within 8 px");
    vi.advanceTimersByTime(1000); expect(session.stats).toHaveBeenCalledTimes(5);
    resetPage(); vi.advanceTimersByTime(1000); expect(session.stats).toHaveBeenCalledTimes(5); expect(listeners.size).toBe(0);
  });
});
