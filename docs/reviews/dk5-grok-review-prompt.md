# Review: the DK5 and L merges (History, the Copilot and the local model, the cable layer and knob menus, the DK4 Minor fixes), read-only. Grok 4.7 at `medium`

Read the files directly with your file tools; do not invoke any skill or plan tool. You are reviewing Creation Studio (React 19 and zustand web app in `apps/web/`, Hono server in `apps/server/`, shared packages in `packages/`). Read only; change nothing.

## What to review (merged today; see `git log --oneline -15`)

- **History window** (spectrum over time; Surface in react-three-fiber, Ridges and Flat on canvas): `apps/web/src/desk/history/**`, `apps/web/src/pages/Synth/audio.ts` `watchMasterSpectrum`.
- **The local model and Copilot:**
  - `packages/core/src/local.ts`, `apps/server/src/local.ts` (the routes; they mount after the Origin/Host guard in `apps/server/src/app.ts`);
  - `packages/synth/src/node/copilot.ts` (prompt, schema, validation, the one repair);
  - `apps/web/src/desk/copilot/**`, `apps/web/src/desk/windows/copilot.tsx`, the lamp in `apps/web/src/desk/StatusBar.tsx`;
  - `packages/cli/src/copilot-tools.ts`, `packages/mcp/src/copilot-tools.ts`.
- **The cable layer and knob menus:** `apps/web/src/desk/cables/**`, `packages/plugin-ui/src/kit/ParamMenu.tsx`, `parameterMenu` and `menu` in `apps/web/src/pages/Synth/pluginbridge.ts`, the changes in `packages/plugin-ui/src/kit/{Knob,Latch,Segments}.tsx`.
- **The DK4 Minor fixes:** `packages/plugin-ui/src/kit/{Instrument,PresetStrip}.tsx`, `apps/web/src/pages/Synth/parts/{RollView,DrumRoll,PlaylistView,ShapeEditor,ModulatorPanel}.tsx`, `apps/web/src/pages/Synth/params.ts` (`headNode` now uses `instrumentRoot`: check every caller still means "the root instrument").

## Look for (most important first)

1. **Correctness:**
   - an action that makes more than one undo step or none;
   - a stale closure over the song;
   - an effect without cleanup (rAF, feeds, observers, listeners, intervals, the spectrum slot: "Too many spectra");
   - a zustand selector building a new object;
   - commands built against the wrong owner or address;
   - silent refusals;
   - the Copilot applying a preview to a changed song;
   - the local route reaching anything but loopback.
2. **Security:**
   - a route that spends or writes answering a GET;
   - the local-model URL or a redirect reaching off the machine;
   - prompt injection from song names changing what is applied without the user's click.
3. **Performance:**
   - per-frame allocation;
   - work while minimised;
   - cable measurement every frame while idle.
4. **The project's rules:** no native `<select>`, no middle dots, no all-caps, plain sentence-case words; `packages/plugin-ui` never imports `apps/web` or a store.
5. **Accessibility:** a menu or slider without a keyboard path; missing labels.

## Output

- A markdown report starting with `# DK5 review (Grok)`.
- Findings ranked most severe first, each with: severity (Major, Minor, Info), `path:line`, what is wrong, a concrete failure scenario, and the fix in one or two lines.
- At most 20 findings, only real problems you can point to, no style nits.
