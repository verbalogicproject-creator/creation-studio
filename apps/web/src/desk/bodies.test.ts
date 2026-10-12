// A window is "built" exactly when it has a body: the registry and the bodies never disagree.
import { describe, expect, it } from "vitest";
import { registeredBodies } from "./bodies.ts";
import { WINDOWS } from "./registry.ts";
import "./windows/index.ts";

describe("window bodies", () => {
  it("registers a body for every built window, and only for those", () => {
    const built = WINDOWS.filter((w) => w.status === "built").map((w) => w.type).sort();
    expect(registeredBodies().sort()).toEqual(built);
  });
});
