// The psy starter song, declared once (here, by the page) and committed for the server: `createSong(…, "psy")` in
// packages/synth/src/node/store.ts reads packages/synth/src/node/templates/psy.json, because a package may not import
// an app (test/boundaries.test.ts). This test is the drift gate: UPDATE_PSY_TEMPLATE=1 regenerates the file on purpose.
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Song } from "@creation-studio/synth";
import { psyTemplate } from "./template.ts";

const file = new URL("../../../../../packages/synth/src/node/templates/psy.json", import.meta.url);
/** Stable bytes: a fixed id, title and clock; the server replaces all four when it makes a song. */
const serialisePsyTemplate = () => `${JSON.stringify({ ...psyTemplate(() => "1970-01-01T00:00:00.000Z"), id: "template-psy", title: "Psy Roll" }, null, 2)}\n`;

describe("the psy template file the server uses", () => {
  it("equals the page's template (UPDATE_PSY_TEMPLATE=1 regenerates deliberately)", () => {
    const bytes = serialisePsyTemplate();
    if (process.env.UPDATE_PSY_TEMPLATE === "1") writeFileSync(file, bytes);
    expect(readFileSync(file, "utf8")).toBe(bytes);
  });
  it("is a valid song whose instrument channels all have an instrument", () => {
    const song = Song.parse(JSON.parse(readFileSync(file, "utf8")));
    expect(song.channels.filter((c) => c.kind === "instrument").every((c) => c.instrument && c.instrument.nodes.length > 0)).toBe(true);
  });
});
