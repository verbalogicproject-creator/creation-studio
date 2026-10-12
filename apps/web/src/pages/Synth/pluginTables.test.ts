import { describe, expect, it, vi } from "vitest";
import { pluginTables } from "./pluginTables.ts";
import type { TableRef } from "./wavetable.ts";

const wav = () => {
  const buffer = new ArrayBuffer(44 + 2048 * 2), v = new DataView(buffer);
  const str = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, buffer.byteLength - 8, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 48000, true);
  v.setUint32(28, 96000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, 4096, true);
  for (let i = 0; i < 2048; i++) v.setInt16(44 + i * 2, Math.sin(i * Math.PI * 2 / 2048) * 32767, true);
  return buffer;
};

describe("the face table view", () => {
  it("lists generated, shipped and user tables and caches decoded frames by reference across faces", async () => {
    const f = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u === "/wavetables/index.json") return Response.json({ tables: [{ id: "wt:akwf/one", name: "One", frames: 1 }] });
      if (u === "/api/wavetables") return Response.json({ tables: [{ asset: { id: "mine", title: "Yours" }, frames: 1 }] });
      return new Response(wav());
    }) as unknown as typeof fetch;
    let ref: TableRef = { kind: "factory", id: "analog" };
    const a = pluginTables(() => ref, f), b = pluginTables(() => ({ kind: "asset", id: "wt:akwf/one" }), f);
    expect(a.table.frames(1)).toHaveLength(32);
    const changed = vi.fn(); const offA = a.table.subscribe(changed), offB = b.table.subscribe(() => {});
    await vi.waitFor(() => expect(a.table.list().some((t) => t.ref === "asset:mine")).toBe(true));
    ref = { kind: "asset", id: "wt:akwf/one" }; a.changed();
    await vi.waitFor(() => expect(a.table.frames(1)).toHaveLength(1));
    expect(a.table.name(1)).toBe("One");
    expect(a.table.frames(1)).toBe(b.table.frames(2));
    expect(vi.mocked(f).mock.calls.filter(([u]) => String(u).includes("one.wav"))).toHaveLength(1);
    offA(); offB(); const count = changed.mock.calls.length; a.changed(); expect(changed).toHaveBeenCalledTimes(count);
    a.dispose(); b.dispose();
  });
  it("keeps generated tables usable when the local library is unavailable and stops notifications on disposal", async () => {
    const a = pluginTables(() => ({ kind: "factory", id: "sine" }), (async () => { throw Error("offline"); }) as typeof fetch);
    const fn = vi.fn(); a.table.subscribe(fn); a.dispose();
    await new Promise((r) => setTimeout(r, 0));
    expect(fn).not.toHaveBeenCalled();
    expect(a.table.frames(2)).toHaveLength(1);
    expect(a.table.name(2)).toBe("Sine");
  });
});
