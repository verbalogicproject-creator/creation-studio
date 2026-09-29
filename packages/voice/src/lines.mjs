// The story's narratable lines. Walks the compiled ink linearly (first choice each time,
// stopping at the ending's choices) and gives each line an id <knot>-<n>, n counting from 0
// within the knot. The knot is taken from the story position after the line.
import { Compiler } from "inkjs/compiler/Compiler";
import fs from "node:fs";
import path from "node:path";

export function storyLines(repo, scene, beats) {
  const ink = fs.readFileSync(path.join(repo, "story", `${scene}.en.ink`), "utf8");
  const story = new Compiler(ink).Compile();
  const out = [];
  const count = {};
  let knot = "before_you_begin";
  for (;;) {
    while (story.canContinue) {
      const text = story.Continue().trim();
      const at = story.state.currentPathString?.split(".")[0];
      if (at && beats[at]) knot = at;
      if (!text) continue;
      const tags = Object.fromEntries(story.currentTags.map((t) => [t.split(":")[0].trim(), t.split(":")[1]?.trim() ?? true]));
      const n = (count[knot] = (count[knot] ?? -1) + 1);
      out.push({ id: `${knot}-${n}`, knot, text, tags });
    }
    if (story.currentChoices.length !== 1) break;
    story.ChooseChoiceIndex(0);
  }
  return out;
}
