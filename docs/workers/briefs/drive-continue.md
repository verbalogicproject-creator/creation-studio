# Continue: Drive's aliasing (do not start over). Sol `high`, the same clone `../cs-drive` (branch `codex/drive`)

Your first pass is committed as a WIP in this clone (read `docs/reviews/inv-044-drive-report.md` and `git show HEAD --stat`). Everything passes except the aliasing gate: with first-order ADAA a 5 kHz sine at full drive folds back at −27.6 to −32 dBc in Soft, Tube, Tape and Hard, and −8.75 dBc in Fold. The target is −60 dBc.

## The task

1. **Oversample the shaping modes:** 4x (polyphase halfband up and down, linear or minimum phase: measure both and pick by aliasing and latency, reporting the latency to the graph's compensation) for Soft, Tube, Tape, Hard and Fold, keeping ADAA inside if it still helps. Target −60 dBc on the 5 kHz test; if Fold cannot reach it at 4x, try 8x for Fold only and report the cost. **Bit mode is exempt** (its aliasing is the effect): label it so in the descriptor's notes and the face.
2. **Keep everything else passing:** exact dry at mix 0 (latency-compensated), 60 s safety, click-free switching, the presets' measurements (re-render and re-measure; report the table again), CPU per mode in phone units (the budget may rise to 2.5 %: report it).
3. **Rules as before** (`docs/workers/briefs/inv044-drive.md`): after the DSP build, restore every other module's descriptor (`git checkout HEAD -- apps/web/public/wam/<other>/descriptor.json`), never leave PC numbers in descriptors.

## Gates and report

As in the original brief. Report the aliasing table per mode (before and after), the oversampling choice, latency, CPU per mode, and the list of commits you would make.
