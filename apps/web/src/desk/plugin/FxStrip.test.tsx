import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command } from "@creation-studio/synth";
vi.mock("react", async (actual) => ({ ...await actual<typeof import("react")>(), ...(await import("../../pages/page-test-support.ts")).hooks }));
import { elements, renderPage, resetPage, textOf } from "../../pages/page-test-support.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { FxStrip, appendEffect, fxChain } from "./FxStrip.tsx";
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
    const later = elements(tree).find((element) => element.props["aria-label"] === "Move Comp later")!;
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
});
