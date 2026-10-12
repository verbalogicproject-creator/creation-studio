import { describe, expect, it, vi } from "vitest";
import { createGesture, type GestureContext } from "../../pages/Synth/playlistgesture.ts";
import { placedOf } from "../../pages/Synth/playlist.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { freshPointerGesture } from "./gesture.ts";
const song = psyTemplate();
const context: GestureContext = { song, blocks: placedOf(song), lanes: ["L1"], selection: [], view: { x: 0, ppb: 20 }, step: 0.25, tool: "select", paint: undefined };
const point = { x: 20, y: 20 };
describe("desktop gesture adapter", () => {
  it("keeps phone double-tap deletion but prevents it on the desk", () => {
    const commit = vi.fn(), output = { draft: vi.fn(), select: vi.fn(), box: vi.fn(), commit };
    const make = () => createGesture(() => context, output, 6, () => 100);
    const phone = make(); phone.down(point); phone.up(point); phone.down(point); phone.up(point);
    expect(commit).toHaveBeenCalledWith("Delete block", expect.anything(), []);
    commit.mockClear(); const desk = freshPointerGesture(make);
    desk.down(point); desk.up(point); desk.down(point); desk.up(point);
    expect(commit).not.toHaveBeenCalled();
  });
  it("delegates a drag, cancellation, long press and the active getters", () => {
    const commit = vi.fn(), menu = vi.fn();
    const desk = freshPointerGesture(() => createGesture(() => context, { draft: vi.fn(), select: vi.fn(), box: vi.fn(), commit, menu }));
    desk.down(point); expect(desk.pendingOnBlock).toBe(true); expect(desk.active).toBe(true);
    desk.move({ x: 100, y: 20 }); desk.up({ x: 100, y: 20 }); expect(commit).toHaveBeenCalledTimes(1);
    commit.mockClear(); desk.down(point); desk.move({ x: 100, y: 20 }); desk.cancel(); desk.up(point); expect(commit).not.toHaveBeenCalled();
    desk.down(point); expect(desk.longPress()).toBe(true); expect(menu).toHaveBeenCalled(); expect(desk.active).toBe(false);
  });
});
