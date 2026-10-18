# Task: pre-G06 wave, lane L4 (blind listening renders). Sonnet, clone `../cs-listening`

You are an implementation worker on Creation Studio. Infer the scope and do the whole job without asking. Today is 2026-10-18. Work only in `../cs-listening` (branch `sonnet/pre-g06-listening`); commit after each finished step (end each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`); never push. No network, no money (renders are local Faust, free).

## Why
Two things were measured but never judged by ear: the Psy Bass 0.4 factory Sounds (LABS §107: the super-saw and voice 2 untuned; the super-saw aliases) and Polish's four characters (LABS §114). The user chose a **blind, loudness-matched A/B** (T1): they rank by ear without knowing which is which, so "louder sounds better" cannot decide.

## The task
1. A script `packages/synth-dsp/scripts/listening-blind.ts` (from `audition-lib.ts`, follow `docs` memory note: solo the processed source, measure against bypass, a clean source per preset):
   - **Set A, Psy Bass:** each factory Sound in `apps/web/public/sounds/psybass/` plays the same 2-bar rolling-bass phrase at 145 BPM (the template's notes), dry.
   - **Set B, Polish:** each of the four characters on the same short full-mix loop (render the Psy template's two bars without the master chain, then each character on it).
   - Each render is measured (integrated LUFS, DSP) and gain-matched to the set's quietest within 0.5 LU; true peak kept under −1 dBTP.
   - Shuffled names (`A1.wav`, `A2.wav`, … `B1.wav`, …) written to `~/Downloads/listening-2026-10-18/`, and a key file `key.json` (name → Sound/character, LUFS, gain applied) written **only** to the clone's `docs/workers/reports/listening-key.json` (not beside the WAVs).
2. A test that the matcher brings two renders of different level within 0.5 LU of each other (structural, no pinned numbers).

## Files you own
`packages/synth-dsp/scripts/listening-blind.ts`, its test, `docs/workers/reports/pre-g06-listening.md` and `listening-key.json`. Nothing else.

## Report
The set sizes, the loudness spread before and after matching, where the WAVs are, any problem.
