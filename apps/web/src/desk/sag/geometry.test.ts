import { expect, it } from "vitest";
import { geometryFailures } from "./geometry.ts";
import { buildSurface } from "./surface.ts";
import type { SagRow } from "./live.ts";
const surface = buildSurface(), viewport = { width: 1920, height: 1080 };
const row: SagRow = { id: "c:transport.play", name: "Play", window: null, value: null, drawn: true, visible: true, rect: { x: 10, y: 10, width: 44, height: 44 }, interactiveRect: { x: 10, y: 10, width: 44, height: 44 } };
it("fails unknown, zero size, off-screen and small real hit boxes", () => {
  expect(geometryFailures(surface, row, [], viewport)).toEqual([]);
  expect(geometryFailures(surface, { ...row, id: "c:invented" }, [], viewport)[0]).toMatch(/unknown/);
  expect(geometryFailures(surface, { ...row, rect: { ...row.rect, width: 0 } }, [], viewport)).toContain(`zero size ${row.id}`);
  expect(geometryFailures(surface, { ...row, rect: { ...row.rect, x: -50 }, visible: false }, [], viewport)).toContain(`off-screen ${row.id}`);
  expect(geometryFailures(surface, { ...row, interactiveRect: { ...row.interactiveRect, height: 19 } }, [], viewport)[0]).toMatch(/hit below 20px/);
  expect(geometryFailures(surface, { ...row, drawn: false, visible: false, rect: { x: 0, y: 0, width: 0, height: 0 } }, [], viewport)).toEqual([]);
});
