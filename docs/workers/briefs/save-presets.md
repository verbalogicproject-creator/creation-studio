# Task: save, browse and manage your own presets on every face, Sol `medium`, clone `../cs-save-presets`

You are an implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-save-presets` (branch `codex/save-presets`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap.

## What exists

- **The preset strip** on every plugin and instrument face: `packages/plugin-ui/src/kit/PresetStrip.tsx` (previous and next, the name well, A/B, copy, undo/redo).
- **The bridge:** `bridge.presets.list()` gives `{id, name, origin: "factory" | "user", tags}`; `bridge.presets.apply(id)` (`packages/plugin-ui/src/bridge.ts`). The studio adapter is `apps/web/src/pages/Synth/pluginbridge.ts`: module presets, plus an instrument's Sounds as `sound:<id>`.
- **The window frame** that loads them: `apps/web/src/desk/plugin/PluginFrame.tsx` with `apps/web/src/desk/plugin/presets.ts` (`loadFacePresets`, `forgetFacePresets`).
- **The server routes** (they exist; use them):
  - `/api/module-presets`: GET `?module=`, POST `{name, module, params, data?, tags}`, PATCH and DELETE `/:module/:id` (`apps/server/src/module-presets.ts`);
  - `/api/sounds`: GET, POST, PATCH and DELETE, for instrument Sounds (`apps/server/src/sounds.ts`).
- **What a Sound is made from:** a channel's instrument and track (`apps/web/src/pages/Synth/sounds.ts`: look for the function the phone page uses to save a Sound).

## The task

1. **"Save as preset…" on every face.** The strip gains a Save key that opens a small dialog in the face's style:
   - a name (1 to 60 characters);
   - tags as segments from the fixed `PresetTag` list (`packages/synth/src/schema/preset.ts`);
   - Save and Cancel.
   - **For an effect:** a module preset from the node's current parameters (and data).
   - **For an instrument:** a Sound from the channel, the same way the phone page saves one.
   - On success: `forgetFacePresets(module)`, reload, and the new preset is the current one in the well.
   - Errors in the face's fault line, in plain words.
2. **The preset list.** Clicking the name well opens a list grouped "Yours" then "Factory" (Sounds for instruments), filtered by tag segments and a search field. A click applies; the current one is marked. On your own presets: rename and delete (delete asks to confirm).
3. **The plumbing:**
   - the strip stays bridge-driven (the plugin family's rule: a face never imports the app). Add an optional `presets.save?(name, tags)`, `presets.rename?(id, name)` and `presets.remove?(id)` to the bridge (additive, optional; the mock implements them in memory; `bridgeContract` checks them when present);
   - the studio adapter implements them over the routes, with fetch injected so tests run without a server.
4. **Tests:**
   - the mock bridge's save, list, rename and remove;
   - the adapter against a fake fetch: the payloads match the route schemas, and a Sound save for an instrument;
   - the strip renders the Save key and the list (`react-dom/server`);
   - no `<select>`, no middle dots.

## Files you own

`packages/plugin-ui/src/kit/PresetStrip.tsx` (and a new `kit/PresetList.tsx`), `packages/plugin-ui/src/bridge.ts` (additive optional members only), `apps/web/src/pages/Synth/pluginbridge.ts`, `apps/web/src/desk/plugin/presets.ts`, `apps/web/src/desk/plugin/PluginFrame.tsx`, kit CSS, and their tests.

## Rules and gates

- Follow `docs/workers/rules.txt`.
- Gates: `npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run packages/plugin-ui apps/web/src/pages/Synth/pluginbridge.test.ts apps/web/src/desk`, and `npm run build` at the end.
- Never the whole suite, never `flock`, no browser (list the Chrome checks).

## Report

- Parts 1–4: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The files.
- The gates.
- The Chrome checks.
