import { describe, expect, it, vi } from "vitest";
import { emptySetup, loadSetup, migrateMappings, useMidiSetup } from "./setup.ts";
const mapping = { address: { owner: { kind: "channel" as const, id: "lead" }, patch: "instrument" as const, node: "inst" }, param: "cutoff", channel: 2, controller: 74 };
describe("global MIDI migration", () => {
  it("migrates old maps to wildcard devices and is idempotent", () => {
    const next = migrateMappings(emptySetup(), [mapping]);
    expect(next.controls[0]).toMatchObject({ device: "*", channel: 2, cc: 74 });
    expect(next.links[0]).toMatchObject({ target: { kind: "param", ...mapping.address, param: "cutoff" }, pickup: false });
    expect(migrateMappings(next, [mapping])).toEqual(next);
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
