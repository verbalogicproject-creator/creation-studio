import { describe, expect, it, vi } from "vitest";
import { emptySetup, editSetupLink, loadSetup, migrateMappings, saveSetup, useMidiSetup } from "./setup.ts";
const mapping = { address: { owner: { kind: "channel" as const, id: "lead" }, patch: "instrument" as const, node: "inst" }, param: "cutoff", channel: 2, controller: 74 };
describe("global MIDI migration", () => {
  it("migrates old maps to wildcard devices and is idempotent", () => {
    const next = migrateMappings(emptySetup(), [mapping]);
    expect(next.controls[0]).toMatchObject({ device: "*", channel: 2, cc: 74 });
    expect(next.links[0]).toMatchObject({ target: { kind: "param", ...mapping.address, param: "cutoff" }, pickup: false });
    expect(migrateMappings(next, [mapping])).toEqual(next);
  });
  it("does not duplicate a migrated target when JSON property order differs", () => {
    const mappingWithCanvas = { ...mapping, address: { node: "eq", canvas: "canvas", patch: "inserts" as const, owner: { id: "lead", kind: "channel" as const } } };
    const next = migrateMappings(emptySetup(), [mappingWithCanvas]);
    expect(migrateMappings(next, [mappingWithCanvas])).toEqual(next);
  });
  it("preserves the latest value and custom name when editing mapping settings", () => {
    const setup = migrateMappings(emptySetup(), [mapping]);
    const oldHardware = setup.controls[0]!;
    const current = { ...setup, controls: [{ ...oldHardware, value: 0.9, name: "Filter dial" }] };
    const edited = editSetupLink(current, { ...setup.links[0]!, invert: true }, { ...oldHardware, encoder: "relative-offset" });
    expect(edited.controls[0]).toMatchObject({ value: 0.9, name: "Filter dial", encoder: "relative-offset" });
    expect(edited.links[0]?.invert).toBe(true);
  });
  it("applies queued edits to the last accepted setup instead of overwriting resting values", async () => {
    useMidiSetup.setState({ setup: migrateMappings(emptySetup(), [mapping]), ready: true });
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; }), firstStarted = new Promise<void>((resolve) => { started = resolve; });
    let count = 0;
    const request = vi.fn(async (_url: unknown, init?: RequestInit) => {
      if (++count === 1) { started(); await gate; }
      return new Response(init!.body as string, { status: 200 });
    });
    const remember = saveSetup((s) => ({ ...s, controls: s.controls.map((c) => ({ ...c, value: 0.85 })) }), request as typeof fetch);
    await firstStarted;
    const edit = saveSetup((s) => ({ ...s, devices: [{ name: "Box", displayName: "Sliders", role: "controls" }] }), request as typeof fetch);
    expect(useMidiSetup.getState().saving).toBe(true);
    release(); await remember; await edit;
    expect(useMidiSetup.getState().setup.controls[0]?.value).toBe(0.85);
    expect(useMidiSetup.getState().setup.devices[0]?.displayName).toBe("Sliders");
    expect(useMidiSetup.getState().saving).toBe(false);
  });
  it("marks migration only after the server has accepted it and retries safely after failure", async () => {
    const data = new Map([["cs-midi-mappings-v1", JSON.stringify([mapping])]]), storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) };
    const get = () => new Response(JSON.stringify(emptySetup()), { status: 200 });
    const refused = vi.fn(async (_url: unknown, init?: RequestInit) => init ? new Response("no", { status: 400 }) : get());
    await loadSetup(refused as typeof fetch, storage); expect(data.has("cs-midi-migrated-v1")).toBe(false);
    const accepted = vi.fn(async (_url: unknown, init?: RequestInit) => init ? new Response(init.body as string, { status: 200 }) : get());
    await loadSetup(accepted as typeof fetch, storage); expect(data.get("cs-midi-migrated-v1")).toBe("1"); expect(useMidiSetup.getState().setup.links).toHaveLength(1);
    accepted.mockClear(); await loadSetup(accepted as typeof fetch, storage); expect(accepted).toHaveBeenCalledTimes(1);
  });
});
