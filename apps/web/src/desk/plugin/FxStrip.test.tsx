import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command } from "@creation-studio/synth";
vi.mock("react", async (actual) => ({ ...await actual<typeof import("react")>(), ...(await import("../../pages/page-test-support.ts")).hooks }));
import { elements, renderPage, resetPage, textOf } from "../../pages/page-test-support.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { applyCommands } from "@creation-studio/synth";
import { FxStrip, appendEffect, dropMove, moveEffect, fxChain } from "./FxStrip.tsx";
import { DRAG_MIME, type DragPayload } from "../registry.ts";

const payloadEvent = (payload: DragPayload) => ({
  preventDefault: vi.fn(), stopPropagation: vi.fn(), clientX: 0,
  currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 100 }) },
  dataTransfer: { types: [DRAG_MIME], getData: () => JSON.stringify(payload), setData: vi.fn(), effectAllowed: "" },
});
const page = (edits: Command[][] = []) => renderPage(() => FxStrip({ song: synthStore.getState().song, channelId: "bass", edit: (_label, commands) => { edits.push(commands); return true; } }));

beforeEach(() => synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }));
afterEach(resetPage);

describe("instrument effects strip", () => {
  it("renders inserts in planned signal order", () => {
    const first = fxChain(synthStore.getState().song, "bass").map((item) => item.name);
    expect(first.length).toBeGreaterThan(1);
    const markup = textOf(page());
    expect(markup.indexOf(first[0]!)).toBeLessThan(markup.indexOf(first[1]!));
  });

  it("keeps each effect and its controls inside one chip, and dims a bypassed effect", () => {
    const song = psyTemplate(), comp = song.channels.find((channel) => channel.id === "bass")!.inserts.nodes.find((node) => node.id === "comp")!;
    comp.bypass = true;
    const tree = renderPage(() => FxStrip({ song, channelId: "bass", edit: () => true }));
    const chips = elements(tree).filter((element) => element.props.className?.split(" ").includes("desk-fx-chip"));
    expect(chips).toHaveLength(fxChain(song, "bass").length);
    const chip = chips.find((element) => element.props.className.includes("is-bypassed"))!;
    for (const label of ["Bypass Comp", "Remove Comp", "Move Comp earlier", "Move Comp later"]) expect(elements(chip).some((element) => element.props["aria-label"] === label)).toBe(true);
    expect(elements(chip).find((element) => element.props["aria-label"] === "Bypass Comp")!.props["aria-pressed"]).toBe(true);
  });

  it("adds the chosen effect at the end in one add_insert envelope", () => {
    const edits: Command[][] = [];
    let tree = page(edits);
    elements(tree).find((element) => element.props["aria-label"] === "Add effect")!.props.onClick();
    tree = page(edits);
    elements(tree).find((element) => element.type === "button" && textOf(element) === "Delay")!.props.onClick();
    expect(edits).toHaveLength(1);
    expect(edits[0]).toHaveLength(1);
    expect(edits[0]![0]).toMatchObject({ op: "add_insert", owner: { kind: "channel", id: "bass" }, patch: "inserts", node: { module: { id: "delay" } } });
    expect(appendEffect(synthStore.getState().song, "bass", "delay").commands).toHaveLength(1);
  });

  it("sends one envelope each for bypass, removal and reordering", () => {
    const edits: Command[][] = [];
    let tree = page(edits);
    const bypass = elements(tree).find((element) => element.props["aria-label"] === "Bypass Comp")!;
    bypass.props.onClick();
    expect(edits).toHaveLength(1);
    expect(edits[0]![0]).toMatchObject({ op: "set_bypass", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" } });

    tree = page(edits);
    const remove = elements(tree).find((element) => element.props["aria-label"] === "Remove Comp")!;
    remove.props.onClick();
    expect(edits).toHaveLength(2);
    expect(edits[1]).toHaveLength(1);
    expect(edits[1]![0]).toMatchObject({ op: "remove_insert", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" } });

    tree = page(edits);
    const later = elements(tree).find((element) => element.props["aria-label"] === "Move Comp earlier")!;
    later.props.onClick();
    expect(edits).toHaveLength(3);
    expect(edits[2]).toHaveLength(1);
    expect(edits[2]![0]).toMatchObject({ op: "move_insert", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" } });
  });

  it("accepts only browser effect drags on the instrument body", () => {
    const edits: Command[][] = [];
    const tree = page(edits);
    const body = elements(tree)[0]!;
    body.props.onDrop(payloadEvent({ kind: "module", module: "acid", version: "0.1.0", category: "instrument" }));
    body.props.onDrop(payloadEvent({ kind: "module", module: "utility", version: "0.1.0", category: "utility" }));
    expect(edits).toEqual([]);
    body.props.onDrop(payloadEvent({ kind: "module", module: "delay", version: "0.1.0", category: "effect" }));
    expect(edits).toHaveLength(1);
    expect(edits[0]).toHaveLength(1);
    expect(edits[0]![0]).toMatchObject({ op: "add_insert", node: { module: { id: "delay" } } });
  });

  describe("reordering through the real command path", () => {
    const order = (song: ReturnType<typeof psyTemplate>) => fxChain(song, "bass").map((item) => item.node.id);
    const run = (song: ReturnType<typeof psyTemplate>, commands: Command[]) => {
      const out = applyCommands(song, commands);
      expect(out.problems).toEqual([]);
      return out.song;
    };
    const three = () => {
      let song = psyTemplate();
      for (const module of ["delay", "reverb"]) {
        if (order(song).length >= 3) break;
        song = run(song, appendEffect(song, "bass", module).commands);
      }
      return song;
    };
    it("moves the middle effect earlier and later, and disables the ends", () => {
      const song = three(), ids = order(song);
      expect(ids.length).toBeGreaterThanOrEqual(3);
      const items = fxChain(song, "bass");
      expect(items[0]!.earlier).toBeUndefined();
      expect(items[items.length - 1]!.later).toBeUndefined();
      const mid = items[1]!;
      expect(order(run(song, moveEffect(mid.address, mid.earlier!)))).toEqual([ids[1], ids[0], ...ids.slice(2)]);
      expect(order(run(song, moveEffect(mid.address, mid.later!)))).toEqual([ids[0], ...ids.slice(2, 3), ids[1], ...ids.slice(3)]);
    });
    it("labels a drop with the dragged effect and skips a no-op drop", () => {
      const song = three(), items = fxChain(song, "bass");
      const move = dropMove(items, items[0]!.address, items[2]!, false)!;
      expect(move.label).toBe(`Move ${items[0]!.name}`);
      expect(order(run(song, move.commands))).toEqual([items[1]!.node.id, items[2]!.node.id, items[0]!.node.id, ...items.slice(3).map((i) => i.node.id)]);
      expect(dropMove(items, items[0]!.address, items[1]!, true)).toBeUndefined();
      const near = dropMove(items, items[2]!.address, items[0]!, true)!;
      expect(order(run(song, near.commands))[0]).toBe(items[2]!.node.id);
    });
  });
});

describe("the Chain Canvas chip", () => {
  it("shows a canvas mark on a Chain Canvas insert, and only there", () => {
    const song = psyTemplate();
    const bass = song.channels.find((channel) => channel.id === "bass")!;
    bass.inserts.nodes.push({ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { params: {}, data: { graph: { nodes: [], edges: [] } } }, bypass: false });
    const tree = renderPage(() => FxStrip({ song, channelId: "bass", edit: () => true }));
    const marks = elements(tree).filter((element) => element.props["data-canvas-mark"] === "true");
    expect(marks).toHaveLength(1);
    const names = elements(tree).filter((element) => element.props.className === "desk-fx-chip-name");
    expect(names.filter((element) => elements(element).some((child) => child.props["data-canvas-mark"] === "true"))).toHaveLength(1);
  });
});
