import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { WindowState } from "@creation-studio/synth";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { RoutingWindow } from "../windows/routing.tsx";
import { bodyFor } from "../bodies.ts";
import { WINDOWS } from "../registry.ts";
import { RoutingContent, RoutingPicker, type Menu } from "./RoutingContent.tsx";
import { routingGraph } from "./model.ts";

const initial = synthStore.getState();
afterEach(() => synthStore.setState(initial, true));
const win = WindowState.parse({ id: "routing", type: "routing", x: 0, y: 0, w: 1100, h: 640 });

describe("Routing server rendering", () => {
  it("registers a built window and shows every column, audio wire and spec key port", () => {
    const song = psyTemplate(); synthStore.setState({ song });
    expect(bodyFor("routing")).toBe(RoutingWindow);
    expect(WINDOWS.find((w) => w.type === "routing")!.status).toBe("built");
    const html = renderToStaticMarkup(<RoutingWindow window={win} />);
    for (const id of ["channel:kick", "channel:bass", "channel:drums", "bus:verb", "bus:delay", "master"]) expect(html).toContain(`data-owner="${id}"`);
    for (const wire of routingGraph(song).wires) expect(html).toContain(`data-wire="${wire.id}"`);
    expect(html).toContain('aria-label="Comp key, key in"');
    expect(html).toContain('data-routing-node="channel:bass/instrument/inst"');
    expect(html).toContain("is-bypassed"); expect(html).toContain("is-off");
    expect(html).not.toContain("<select"); expect(html).not.toContain("·");
  });
  it("renders the master and an empty patch without DOM or audio", () => {
    const song = psyTemplate(); song.channels = []; song.buses = []; song.master.inserts = { nodes: [], edges: [], macros: [] };
    const html = renderToStaticMarkup(<RoutingContent song={song} />);
    expect(html.match(/data-owner=/g)).toHaveLength(1);
    expect(html).toContain('data-wire="master/inserts/implicit"');
    expect(html).toContain("Reset layout");
  });
  it("renders effect, key, output, send, move and edge pickers with plain refusal hints", () => {
    const song = psyTemplate(), graph = routingGraph(song), wire = graph.wires.find((w) => w.edge === "e-in-eq" && w.owner.id === "bass")!;
    const node = graph.nodes.find((n) => n.id === "channel:bass/inserts/comp")!;
    const menus: Menu[] = [
      { type: "effects", wire, branch: false, x: 0, y: 0 }, { type: "effects", wire, branch: true, x: 0, y: 0 },
      { type: "key", address: node.address!, x: 0, y: 0 }, { type: "output", owner: node.owner, x: 0, y: 0 },
      { type: "send", owner: node.owner, x: 0, y: 0 }, { type: "move", node, x: 0, y: 0 }, { type: "edge", wire, x: 0, y: 0 },
    ];
    for (const menu of menus) {
      const html = renderToStaticMarkup(<RoutingPicker menu={menu} song={song} graph={graph} run={() => true} close={() => {}} />);
      expect(html).toContain('role="dialog"'); expect(html).not.toContain("<select"); expect(html).not.toContain("·");
      if (menu.type === "key") { expect(html).toContain("Own signal"); expect(html).toContain("before fader"); expect(html).toContain("disabled"); expect(html).toMatch(/loop|itself/); }
      if (menu.type === "effects") { expect(html).toContain("Search effects"); expect(html).toContain("Pro EQ"); expect(html).toContain("Blend"); }
    }
  });
});
