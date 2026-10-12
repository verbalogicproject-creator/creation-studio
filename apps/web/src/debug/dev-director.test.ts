import { expect, it } from "vitest";
import { devDirector, installDevDirector } from "./dev-director.ts";

it("exposes read-only director sensors only with dev=1 and revokes them on unmount", () => {
  const view = { location: { href: "http://localhost/?dev=0" } } as unknown as Window;
  installDevDirector(view)(); expect(view.__director).toBeUndefined();
  view.location.href = "http://localhost/?dev=1";
  const off = installDevDirector(view);
  expect(view.__director).toBe(devDirector);
  expect(Object.keys(devDirector)).toEqual(["getState", "state", "report"]);
  off(); expect(view.__director).toBeUndefined();
});
