# Task: two coordinator-found bugs from today's Chrome checks. Sol `medium`, clone `../cs-fixb`

You are an implementation worker on Creation Studio, a private psytrance DAW. Both bugs were seen in Chrome by the coordinator on the "Browser checks" song.
- **Where:** only `../cs-fixb` (branch `codex/fixb`). **Commits:** list them ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## Bugs

1. **`window.__sag.open("w:glassbox")` reports success but nothing opens** (`apps/web/src/desk/sag/live.ts:95-140`). In Chrome with `?desk=1&dev=1`, the call returned `{ ok: true, id: "w:glassbox", window: null, drawn: false }` and no window appeared; the Windows menu opens it fine. Find why (the `open` path for a single-instance window, the agent-safe check, an awaited render, or the result being computed before the workspace store updates) and make `open` either open and focus the window and return `drawn: true` once its `data-sag-id` element is in the document (wait a frame or two, bounded), or return `{ ok: false, reason }`. Never report `ok: true` for a window that is not drawn. Test with a fake document and the workspace store; cover a single-instance window (`glassbox`, `findings`, `mixer`) and a per-target one (`plugin`).
2. **Doubled words in overlay names** (`packages/synth/src/node/surface/overlay.ts`): the Glassbox shows "Wavetable Wavetable Key tracking", "Bass Comp Bass" and the like, because instance names join the track name, the node's name and the parameter label even when they repeat. Build names from distinct parts (track, then node only when it differs from the track and the module, then the parameter label) and collapse a repeated word in a row; the same helper should replace any local copy (the SG gaps lane added `plainWords` in `retrieve.ts`: reuse or move it to one shared place in `surface/`). Test: no overlay node name repeats a word twice in a row on `psyTemplate()` and on a song with a track named like its module.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never `packages/plugin-ui/**` (WT3), `apps/web/src/desk/copilot/**` (SG-UI-c), `packages/cli/**` (SG5), `apps/web/scripts/make-sounds.mjs` or `apps/web/public/sounds/**` (WT4); no network, no spend. Regenerate the surface graph with `UPDATE_SURFACE_GRAPH=1` once at the end if names in the artifact change.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/desk/sag packages/synth/test/surface-*.test.ts packages/synth/test/copilot*.test.ts`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Bugs 1–2: Done, Blocked or Cancelled; the cause of bug 1 in one paragraph; the commits; `path:line` cites.
