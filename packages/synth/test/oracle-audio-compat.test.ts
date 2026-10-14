import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { ordinaryAudioFixture } from "./oracle-audio-fixture.ts";

const captured = JSON.parse(fs.readFileSync(new URL("./fixtures/oracle-audio-before-gain.json", import.meta.url), "utf8"));
describe("ordinary audio without the Oracle gain hook", () => {
  it.each(["tape", "late", "stretch"] as const)("%s matches the pre-edit render at two chunk sizes", (mode) => {
    for (const chunk of [128, 173]) expect(ordinaryAudioFixture(mode, chunk)).toBe(captured.fixtures[mode]);
  });
});
