# Task: Pro EQ per-band solo and listen (from INV-040's later list). Sonnet, clone `../cs-eqlisten`

You are an implementation worker on Creation Studio, a private psytrance DAW. Read `docs/reviews/docs-inventory.md` INV-040 (Pro EQ's later list), the Pro EQ DSP (`packages/synth-dsp/dsp/proeq.dsp`), its descriptor, its face (`packages/plugin-ui/src/proeq/`), the Pro Filter Stage B+ merge for how a module version bump keeps old songs' sound (descriptor versioning; existing parameters never renamed or reordered), and `CLAUDE.md`'s DSP rules: `x*x` → `sq()`; the JS math allow-list; **after `npm run build -w packages/synth-dsp`, restore every other module's descriptor** (`git checkout HEAD -- apps/web/public/wam/<other>/descriptor.json`; the build writes PC CPU numbers into them); Pro EQ's own CPU stays in phone units (it is the reference: 4.335 % on the phone; re-measure only if your change costs something, and say how).
- **Where:** only `../cs-eqlisten` (branch `claude/eqlisten`). **Commit** after each step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## The task

1. **Listen a band:** a new `listen` parameter (0 = off, 1..N = the band) that, when set, outputs only that band's region: the signal through a band-pass matching the band's frequency and Q (for a bell or notch), or the band's shelf or cut region, at a safe level, so you hear what the band touches. Exact output unchanged when `listen` is 0 (bit-identical: test it).
2. **The face:** holding Alt (or a long press on touch) on a band's handle listens to it while held (the gesture sets `listen` and restores 0 on release, never leaving it on; not an undo step), with the band highlighted and a "Listening to band N" note; a per-band solo key in the band's inspector does the same as a latch.
3. **A version bump** if the parameter list changes (0.1.0 to 0.2.0), with the layout map placing `listen` as hidden or on the inspector, and existing presets and Sounds keeping their sound.
4. **Tests:** listen 0 is bit-identical to before; listening to a bell band attenuates a far-away sine by at least 20 dB and passes a sine at the band's frequency; the face's hold gesture restores 0 on release; the panel and no-loose-ends gates.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; never other modules' DSP; never `packages/synth/src/host/**`, `packages/synth/src/engine/**`; no network, no spend, no browser.

## Gates

`npm run typecheck`; `npm run build -w packages/synth-dsp` (then restore the other descriptors); `npx vitest run packages/synth-dsp packages/plugin-ui apps/web/src/pages/Synth/presets.test.ts`; `npm run build`; the licence audit. Never the whole suite, never `flock`, nothing left running.

## Report

Steps 1–4: Done, Blocked or Cancelled; the commits; `path:line` cites.
