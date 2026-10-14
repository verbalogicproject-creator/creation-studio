// Pure prompt construction: no provider, library, environment or model calls.
export type OraclePromptRecipe = { prompt: string; task: string; knobs: { energy?: number; darkness?: number; density?: number } };
export type OraclePromptContext = { role: string; prompt?: string; bpm: number; key?: { tonic: string; mode: "major" | "minor" }; bars: number };
const level = (n: number) => n < 1 / 3 ? "low" : n > 2 / 3 ? "high" : "medium";
export function renderOraclePrompt(recipe: OraclePromptRecipe, context: OraclePromptContext): string {
  if (recipe.task === "quote") return "Spoken word only, not sung. Voice only: no background music, no drone, no pad, no instruments, no beat, no ambience. Silence between phrases. Dry, close to the microphone.";
  const rules = [
    `Psytrance ${context.role} part. ${context.bpm} BPM.`,
    context.key ? `Key: ${context.key.tonic} ${context.key.mode}.` : "",
    ...(["energy", "darkness", "density"] as const).map((k) => `${k}: ${level(recipe.knobs[k] ?? 0.5)}.`),
    `${context.bars} bars; steady looping phrase, no intro or ending.`,
    context.role === "vox" ? "Vocal texture." : "Instrumental only. Strictly no vocals, no singing, no spoken voice.",
  ].filter(Boolean).join(" ");
  // The broker's caption limit is 512. Truncate only the free brief, preserving every constraint.
  const brief = [context.prompt, recipe.prompt].filter(Boolean).join(" ").trim();
  return `${brief.slice(0, Math.max(0, 511 - rules.length))} ${rules}`.trim();
}
