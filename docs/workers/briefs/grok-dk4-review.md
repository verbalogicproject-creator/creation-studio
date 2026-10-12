# Review: the DK3 and DK4 merges of the desk, read-only. Grok 4.7 at `medium`

You are reviewing Creation Studio's desktop workspace (React 19 and zustand; `apps/web/src/desk/`) and the plugin faces (`packages/plugin-ui/`). Read only; change nothing.

## What to review (merged in the last day)

- **The Mixer:** `apps/web/src/desk/mixer/**`, `apps/web/src/desk/windows/mixer.tsx`.
- **The Routing view:** `apps/web/src/desk/routing/**`, `windows/routing.tsx`.
- **The editor windows:** `apps/web/src/desk/editors/**`, `windows/editors.tsx`.
- **The panel and tool windows:** `apps/web/src/desk/panels/**`, `apps/web/src/desk/tools/**`.
- **The plugin frame and faces:** `apps/web/src/desk/plugin/**`, `packages/plugin-ui/src/{proeq,profilter,instruments}/**`, `packages/plugin-ui/src/kit/Instrument.tsx`.
- **The studio bridge:** `apps/web/src/pages/Synth/pluginbridge.ts`.

## Look for (most important first)

1. **Correctness bugs:**
   - a gesture that makes more than one undo step, or none;
   - a stale closure over the song;
   - an effect without cleanup (listeners, `requestAnimationFrame`, feeds, intervals);
   - a zustand selector that builds a new object (React error 185);
   - a command built from the wrong owner or address;
   - refusals that fail silently.
2. **Performance:**
   - per-frame work or allocation in render paths;
   - meters or spectra running while a window is minimised;
   - a polling loop per control.
3. **The project's rules:**
   - no native `<select>`, no middle dots, no all-caps;
   - plain sentence-case words;
   - the plugin-ui boundary (`packages/plugin-ui` never imports `apps/web` or a store).
4. **Accessibility gaps:** no keyboard path to an action; missing labels.

## Output

- A markdown report, starting with `# DK4 review (Grok)`.
- Findings ranked most severe first, each with: severity (Major, Minor, Info), `path:line`, what is wrong, a concrete failure scenario, and the fix in one or two lines.
- At most 25 findings.
- Only real problems you can point to in the code, no style nits.
