// The record latches: a Rec key on each macro and "Record moves" on a surface control's menu.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import { macroSource } from "./macros.ts";
import { isModArmed, resetModRec, toggleModRec } from "./modrec.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { MacroRow } from "./parts/MacroRow.tsx";
import { synthStore } from "./store.ts";
import { addControl } from "./surface.ts";
import { surfaceMenu } from "./surfacemenu.ts";
import { psyTemplate } from "./template.ts";

setModuleFacts(parseDescriptor("psybass", JSON.parse(bassRaw)));
beforeEach(() => { resetModRec(); synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }); });

describe("record latches", () => {
  it("each of the four macros has a Rec key that arms it", () => {
    const off = renderToStaticMarkup(<MacroRow channelId="bass" />);
    for (const n of [1, 2, 3, 4]) expect(off).toContain(`data-ctl="macro.${n}.record"`);
    expect(off).not.toContain('aria-pressed="true"');
    expect(toggleModRec(macroSource("bass", "m1"))).toBe(true);
    expect(isModArmed(macroSource("bass", "m1"))).toBe(true);
  });
  it("a slider's menu offers Record moves and arms it; an XY pad's does not", () => {
    const slider = addControl(synthStore.getState().song, "slider", 4);
    synthStore.getState().edit("Add slider", slider.commands!);
    const item = surfaceMenu({ controlId: slider.id!, ask: { rename() {}, move() {}, resize() {}, cables() {}, remove() {} } }).find((i) => i.id === "record")!;
    expect(item.label).toBe("Record moves");
    item.onSelect?.();
    expect(isModArmed({ kind: "control", ref: slider.id! })).toBe(true);
    const xy = addControl(synthStore.getState().song, "xy", 4);
    synthStore.getState().edit("Add xy", xy.commands!);
    expect(surfaceMenu({ controlId: xy.id!, ask: { rename() {}, move() {}, resize() {}, cables() {}, remove() {} } }).some((i) => i.id === "record")).toBe(false);
  });
});
