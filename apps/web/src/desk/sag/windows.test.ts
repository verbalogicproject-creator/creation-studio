import { expect, it } from "vitest";
import { WINDOWS } from "../registry.ts";
import { AGENT_SAFE_WINDOWS, AGENT_REFUSED_WINDOWS, requireAgentWindow } from "./windows.ts";

it("every built window deliberately allows or refuses agent opening", () => {
  for (const w of WINDOWS.filter((w) => w.status === "built")) {
    const safe = AGENT_SAFE_WINDOWS.has(w.type), reason = AGENT_REFUSED_WINDOWS[w.type];
    expect(Number(safe) + Number(!!reason), w.type).toBe(1);
    if (safe) expect(() => requireAgentWindow(w.type)).not.toThrow();
    else expect(() => requireAgentWindow(w.type)).toThrow(reason);
  }
  expect(() => requireAgentWindow("sing")).toThrow("not been audited");
});
