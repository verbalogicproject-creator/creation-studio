# Every key on every instrument gate

Parts 1–4: **Done** (implementation and pure checks). Browser execution belongs to the coordinator and was not performed.

- Part 1: `apps/web/scripts/keys-gate.ts:18` reads only the Browser checks ID and declared inventory; `:52` refuses another title before launching. `:105` visits all nine instruments, reuses instrument tracks or installs exact geometry fixtures, arms through the actual MIDI chooser, waits for the drawn face and presses/releases every drawn face-note identity plus every KEY_NOTES entry. `:144` repeats in light/stopped and shared/playing modes. Desk Play starts audio inside its real click (`:101`). Missing instruments, strips, modes and journeys are failures; later instruments still run within the time budget.
- Part 2: `apps/web/src/debug/dev-director.ts:10` exposes read-only director sensors only on explicitly requested `?dev=1` pages, mounted beside SAG at `apps/web/src/desk/Desk.tsx:70`. `apps/web/src/desk/sag/keys-gate.ts:17` judges all six note stages through worklet, preserving the first broken stage/detail. Output levels, including silence, remain informational. The script snapshots prior IDs and matches a fresh note by exact pitch (`apps/web/scripts/keys-gate.ts:155`).
- Part 3: `apps/web/scripts/keys-gate.ts:30` writes ignored `.sag/keys-gate.json`; per-key failure reports include director collaborative text (`:169`). Tables include pressed/expected, complete journeys, first break and output range. `:199` cleans up only this run's fixtures, then closes the browser. Exit status is 1 for failures, incomplete coverage or refused cleanup (`:214`). Budgets: 75 seconds per instrument, 510 seconds for work, hard browser shutdown at 570 seconds and process termination five seconds later if shutdown hangs. Ordinary calls and polling are also bounded.
- Part 4: `apps/web/src/desk/sag/keys-gate.test.ts:10` tests the declared instrument/key join, complete and silent journeys, broken worklets, missing journeys/stages, unobserved worklets and JSON report/partial sweep behavior. `apps/web/src/debug/dev-director.test.ts:4` checks exposure and revocation.

Coordinator run after building this branch into the target server's web assets:

```sh
npx tsx apps/web/scripts/keys-gate.ts http://127.0.0.1:5174
```

Use the existing coordinator server, with `STUDIO_DEV_BRIDGE=1` for missing fixtures. The script enables the actual consent switch only in its disposable browser context. Requires `~/pw/package.json` with playwright-core, Chrome and the existing `~/pw/.check-song`. No server starts automatically. The report lives in `.sag/keys-gate.json`, already ignored by the repository. No push was performed.

Verification: `npm run typecheck`, `npx tsc -p apps/web --noEmit`, and `npx vitest run apps/web/src/debug apps/web/src/desk/sag` pass (13 files, 42 tests). The new tests are included in those folders. The coordinator script also passes a standalone TypeScript check with explicit Node/DOM types, because the normal web tsconfig includes only `src`.

Gaps and unverified behavior: no browser, script, server or audio engine was run; real control drawing, gestures, audio startup, arming, fixture cleanup and journey timings remain for the coordinator. Missing SAG strips are deliberately reported, including interim faces if they lack note identities. This gate checks SAG's audition seam for face notes and bubbling computer-key events; it does not prove pointer hit testing or audible quality. Per-instrument deadlines are checked at action boundaries; an in-flight bounded call can finish after its budget before the next action rejects. The hard watchdog reports possibly incomplete fixture cleanup if the browser is unresponsive. No runtime measurement report was fabricated. No package files or prohibited lane files were changed.

Commits: none created. The requested commit was attempted with subject `Add SAG key gate judged by director note journeys` and trailer `Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>`. Both `git add` and `git commit` were denied: `Unable to create .../cs-keys/.git/index.lock: Read-only file system`. This session permits workspace edits but mounts `.git` read-only and does not allow escalation. The implementation remains unstaged on `codex/keys`, ready for the coordinator to review and commit; no push was attempted.
