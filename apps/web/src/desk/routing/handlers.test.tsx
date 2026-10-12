import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "@creation-studio/synth";
vi.mock("react", async (actual) => ({ ...await actual<typeof import("react")>(), ...(await import("../../pages/page-test-support.ts")).hooks, useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn }));
import { elements, renderPage, resetPage, textOf } from "../../pages/page-test-support.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { workspaceStore } from "../workspace.ts";
import { ContextMenu } from "../ContextMenu.tsx";
import { DRAG_MIME } from "../registry.ts";
import { RoutingContent, RoutingPicker } from "./RoutingContent.tsx";

const event = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn(), button: 0, pointerId: 1, clientX: 50, clientY: 50 });
const page = () => renderPage(() => RoutingContent({ song: synthStore.getState().song }));
const wireHit = (tree: ReturnType<typeof page>) => elements(tree).find((e) => e.props["aria-label"] === "Bass: in.out to eq.in" && e.type === "path")!;
beforeEach(() => { synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }); workspaceStore.getState().load(Workspace.parse({})); });
afterEach(() => { resetPage(); vi.unstubAllGlobals(); });

describe("Routing handlers without DOM", () => {
  it("drops a browser module onto the wire in one undo step and refuses an instrument", () => {
    const drop = { ...event(), dataTransfer: { types: [DRAG_MIME], getData: () => JSON.stringify({ kind: "module", module: "utility" }) } };
    wireHit(page()).props.onDrop(drop);
    expect(synthStore.getState().song.channels[1]!.inserts.nodes.at(-1)!.module.id).toBe("utility");
    expect(synthStore.getState().undoStack).toHaveLength(1);
    synthStore.getState().undo(); expect(synthStore.getState().song.channels[1]!.inserts.nodes).toHaveLength(2);
    wireHit(page()).props.onDrop({ ...drop, dataTransfer: { ...drop.dataTransfer, getData: () => JSON.stringify({ kind: "module", module: "acid" }) } });
    expect(textOf(page())).toContain("effect, utility or modulator"); expect(synthStore.getState().undoStack).toHaveLength(0);
  });
  it("opens the node's Plugin window through openPlugin", () => {
    const tree = page(), node = elements(tree).find((e) => e.props["aria-label"] === "Open Comp")!;
    node.props.onClick();
    expect(workspaceStore.getState().windows.at(-1)).toMatchObject({ type: "plugin", ref: { kind: "node", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" } } });
    expect(synthStore.getState().undoStack).toHaveLength(0);
  });
  it("moves a box without editing the song or opening its plugin", () => {
    const tree = page(), node = elements(tree).find((e) => e.props["aria-label"] === "Open Comp")!, svg = elements(tree).find((e) => e.type === "svg")!;
    const before = synthStore.getState().song;
    node.props.onPointerDown(event()); svg.props.onPointerMove({ ...event(), clientX: 100, clientY: 80 }); svg.props.onPointerUp(event()); node.props.onClick();
    expect(synthStore.getState().song).toBe(before); expect(workspaceStore.getState().windows).toHaveLength(0);
    const moved = elements(page()).find((e) => e.props["data-routing-node"] === "channel:bass/inserts/comp")!;
    expect(moved.props.transform).not.toBe(elements(tree).find((e) => e.props["data-routing-node"] === "channel:bass/inserts/comp")!.props.transform);
  });
  it("connects actual output-to-input drag handlers once and reports a cycle", () => {
    let tree = page();
    const drag = (from: string, to: string, port: string) => {
      const output = elements(tree).find((e) => e.props["data-routing-node"] === from && e.props["data-routing-port"] === "out")!;
      const svg = elements(tree).find((e) => e.type === "svg")!;
      vi.stubGlobal("document", { elementFromPoint: () => ({ closest: () => ({ getAttribute: (name: string) => name === "data-routing-node" ? to : port }) }) });
      output.props.onPointerDown(event()); svg.props.onPointerMove({ ...event(), clientX: 100 }); svg.props.onPointerUp({ ...event(), clientX: 100 });
    };
    drag("channel:bass/inserts/in", "channel:bass/inserts/comp", "in");
    expect(synthStore.getState().undoStack).toHaveLength(1);
    tree = page(); drag("channel:bass/inserts/comp", "channel:bass/inserts/eq", "in");
    expect(synthStore.getState().undoStack).toHaveLength(1); expect(textOf(page())).toMatch(/loop|cycle/i);
  });
  it("uses the desk ContextMenu to open the branch picker and commits its actual choice atomically", () => {
    wireHit(page()).props.onContextMenu(event());
    const context = elements(page()).find((e) => e.type === ContextMenu)!;
    expect(context.props.commands.map((c: { label: string }) => c.label)).toContain("Add a parallel branch…");
    context.props.onRun("branch");
    const picker = elements(page()).find((e) => e.type === RoutingPicker)!;
    resetPage();
    const choices = renderPage(() => RoutingPicker(picker.props as Parameters<typeof RoutingPicker>[0]));
    elements(choices).find((e) => e.type === "button" && textOf(e) === "Utility")!.props.onClick();
    expect(synthStore.getState().undoStack).toHaveLength(1);
    expect(synthStore.getState().song.channels[1]!.inserts.nodes.at(-1)!.module.id).toBe("blend");
    expect(synthStore.getState().song.channels[1]!.inserts.edges).toHaveLength(6);
  });
  it("opens the key picker from the notch and applies the shared Kick choice", () => {
    const port = elements(page()).find((e) => e.props["data-routing-node"] === "channel:bass/inserts/comp" && e.props["data-routing-port"] === "key")!;
    port.props.onClick(event());
    const picker = elements(page()).find((e) => e.type === RoutingPicker)!;
    resetPage();
    const choices = renderPage(() => RoutingPicker(picker.props as Parameters<typeof RoutingPicker>[0]));
    elements(choices).find((e) => e.type === "button" && textOf(e) === "Kick, before fader")!.props.onClick();
    expect(synthStore.getState().song.channels[1]!.inserts.nodes.find((n) => n.id === "comp")!.key).toEqual({ from: { kind: "channel", id: "kick" }, tap: "pre" });
    expect(synthStore.getState().undoStack).toHaveLength(1);
  });
});
