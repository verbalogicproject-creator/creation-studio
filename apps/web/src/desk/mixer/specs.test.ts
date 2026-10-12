import { describe, expect, it } from "vitest";
import { mixerSpec } from "./specs.ts";

describe("mixer port specs", () => {
  it("reads Comp's real key from DSP counts with the shared normalizer", () => {
    expect(mixerSpec("comp")!.ports.find((p) => p.role === "key")).toMatchObject({ name: "key", kind: "audio", direction: "in", channels: 2 });
  });
  it("keeps explicit utility inputs as main inputs rather than mistaking them for keys", () => {
    for (const id of ["blend", "mix", "utility", "crossover"]) expect(mixerSpec(id)!.ports.some((p) => p.role === "key")).toBe(false);
    expect(mixerSpec("blend")!.ports.some((p) => p.name === "b")).toBe(true);
    expect(mixerSpec("mix")!.ports.some((p) => p.name === "in4")).toBe(true);
  });
});
