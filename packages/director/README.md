# @creation-studio/director

The console director: a tiny, dependency-free hub that turns scattered logs into **journeys** and a **report you paste to your AI**.

It is the user's own design, first drawn in 2025 for Background Studio's debug console (`3.html`): **sensors** report to an invisible
**Console Director**, which feeds a **debug console** with Clear, Copy and Report. Creation Studio uses it for its Journey console.

## The idea

- A **journey** is one event's path through your app: a note from a MIDI key to the speaker, a narration line from the script to the saved take.
- Each part of the app is a **reporter**: it adds a **stage** (`ok` true, false for the break, or null for information).
- The director marks the **first failing stage** as the break, and closes a journey that never finishes as broken (a lost stage is a bug too).
- **State providers** describe the app as it is right now.
- The **collaborative report** puts the state and the recent journeys, broken ones first, in plain text: press a button, paste it to the AI.

## Use

```ts
import { createDirector, collaborativeReport } from "@creation-studio/director";

type Kind = "narration" | "image" | "system";
export const director = createDirector<Kind>({ maxJourneys: 200, timeoutMs: 3000 });

const id = director.begin("narration", "Scene 3, take 2");
director.stage(id, "script", true, "42 words");
director.stage(id, "tts", false, "quota exceeded");   // the break
director.end(id);

director.registerState("story", () => ({ scene: 3, voice: "Kore" }));
navigator.clipboard.writeText(collaborativeReport(director, { title: "Arrivals" }));
```

In React, read it with `useDirectorState(director, (s) => s.broken)` from `@creation-studio/director/react` (select a primitive or a
reference the director keeps, such as `s.journeys`).

## Rules it keeps

Reporting never throws and never changes your app. The history is capped. No DOM, no dependencies: it runs in a page, a worker, Node or a test.
