import { describe, expect, it } from "vitest";
import { renderOraclePrompt } from "@creation-studio/prompt/oracle";
const context = { role: "lead", bpm: 145, key: { tonic: "F#", mode: "minor" as const }, bars: 9 };
describe("Oracle prompts", () => {
  it("carries role, song tempo/key, all knobs and strict instrumental rules", () => {
    const recipe = { task: "text2music", prompt: "Acid melody", knobs: { energy: 1, darkness: 0, density: 0.5 } };
    const prompt = renderOraclePrompt(recipe, context);
    for (const word of ["lead", "145 BPM", "F# minor", "energy: high", "darkness: low", "density: medium", "9 bars", "Strictly no vocals", "Acid melody"]) expect(prompt).toContain(word);
    expect(renderOraclePrompt(recipe, context)).toBe(prompt);
  });
  it("preserves constraints when a brief must fit the broker's 512 characters", () => {
    const prompt = renderOraclePrompt({ task: "cover", prompt: "long ".repeat(400), knobs: {} }, { ...context, prompt: "row brief" });
    expect(prompt.length).toBeLessThanOrEqual(512);
    expect(prompt).toContain("Strictly no vocals");
    expect(prompt).toContain("145 BPM");
  });
  it("distinguishes a vocal texture and strict spoken quotes", () => {
    const recipe = { task: "text2music", prompt: "", knobs: {} };
    expect(renderOraclePrompt(recipe, { ...context, role: "vox" })).toContain("Vocal texture");
    const quote = renderOraclePrompt({ ...recipe, task: "quote" }, context);
    expect(quote).toContain("Voice only: no background music");
    expect(quote).toContain("not sung");
  });
});
