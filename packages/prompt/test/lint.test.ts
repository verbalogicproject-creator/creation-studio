import { describe, expect, it } from "vitest";
import { lint, renderPrompt, type MusicSpec } from "@creation-studio/prompt";

const clip = "lyria-3-clip-preview";
describe("prompt linter (free, before spending)", () => {
  it("errors on artist references", () => expect(lint("sad piano that sounds like Radiohead", clip).some((l) => l.level === "error")).toBe(true));
  it("errors on a too-short prompt", () => expect(lint("piano", clip)[0].level).toBe("error"));
  it("tips when tempo and key are missing", () => {
    const l = lint("Warm acoustic guitar with soft pads, calm and open.", clip);
    expect(l.map((x) => x.message).join(" ")).toMatch(/BPM/);
    expect(l.map((x) => x.message).join(" ")).toMatch(/key/);
  });
  it("warns when an instrumental project lacks the instruction", () => expect(lint("Warm acoustic guitar at 70 BPM in G major.", clip, { instrumental: true }).some((l) => l.level === "warn")).toBe(true));
  it("warns about timestamps on a model without them", () => expect(lint("[0:00-0:10] intro at 70 BPM in G major, piano", clip).some((l) => /timestamps/.test(l.message))).toBe(true));
  it("passes a complete prompt", () => expect(lint("Gentle acoustic chamber music at 70 BPM in G major. Nylon guitar, soft viola. Instrumental only, no vocals.", clip, { instrumental: true })).toEqual([]));
});

describe("render a spec", () => {
  const spec: MusicSpec = { title: "t", genre: "ambient", instruments: ["felt piano", "cello"], bpm: 66, key: "D major", mood: ["calm", "warm"], instrumental: true, lengthSeconds: 60, sections: [{ from: "0:00", to: "0:30", label: "A", description: "piano alone." }], avoid: ["drums"], notes: "" };
  it("Clip gets a shape sentence, not timestamps", () => { const p = renderPrompt(spec, clip); expect(p).not.toMatch(/\[0:00/); expect(p).toMatch(/Instrumental only/); });
  it("3.5 gets timestamps", () => expect(renderPrompt(spec, "lyria-3.5")).toMatch(/\[0:00-0:30\] A: piano alone\./));
});
