# Task: SG-UI-b, the findings review window from the approved design. Sonnet, clone `../cs-sgui-b`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19, zustand, a desk of floating windows). **The design is approved by the user:** `docs/design/glassbox/findings.html` (+ `glassbox.css`, `glassbox.js`, `NOTES.md`). Build it as a real desk window, faithful to the mockup.
- **Where:** only `../cs-sgui-b` (branch `claude/sgui-b`). **Commit** after each finished step ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"); never push.

## What exists

- `packages/synth/src/node/surface/findings.json` (39 findings: 34 admitted, 3 candidate, 2 rejected; shape in `findings.schema.json`), excerpts read lazily and hash-verified by `packages/synth/src/node/surface/evidence.ts`.
- A parallel Sol lane (SG-UI-a, `../cs-sgui-a`) builds `apps/web/src/desk/glassbox/FactChip.tsx` and `StatusMark.tsx` with props `FactChip({ id, name, status?, missing?, hideType?, onOpen? })` and `StatusMark({ status })`. **Do not create those files;** write yours against those props with a local stub in your tests if needed, and note it. The coordinator merges both.
- Desk windows: `apps/web/src/desk/registry.ts`, bodies in `apps/web/src/desk/windows/*.tsx` via `registerBody`; SAG ids and `apps/web/src/desk/sag/windows.ts` (`AGENT_SAFE_WINDOWS`; this window is **not** agent-safe for writes: see below).

## The task

1. **Read route:** `GET /api/surface/findings` (new `apps/server/src/findings.ts`): every finding with its admission and its verified excerpt (lines around the cited range; `stale: true` when the hash no longer matches). GET only, no spend.
2. **Write route, coordinator-only:** `POST /api/surface/findings/:id` `{ admission: "admitted" | "candidate" | "rejected", status?, verified_here? }`, allowed **only when `STUDIO_DEV_BRIDGE=1`** (the dev flag; otherwise 403 with a plain reason), Origin-guarded like every `/api/*` route, writing `findings.json` atomically (temp file + rename, two-space JSON, trailing newline, order kept). It never edits a claim or quote (a wrong claim is rejected and redrafted). After a write the response says to regenerate the graph (`UPDATE_SURFACE_GRAPH=1`); never regenerate from the server.
3. **The window `findings`** ("Findings", Windows menu, SAG id `w:findings`): To review / Admitted / Rejected tabs with counts; the list with status shapes; the detail with the claim, the status segment (five shapes), the Checked here latch, the about chips (FactChip, click opens the Glassbox via `openGlassbox` from SG-UI-a: guard if absent), the excerpt with cited lines and the quote highlighted, Admit (A), Keep as candidate (J), Reject (R), Send back to review; J and K move. When the write route is off, the actions are disabled with the reason shown. Desk tokens only, no native select, no middle dots (the wording gate).
4. **Agent safety:** add `findings` to `AGENT_SAFE_WINDOWS` (it only reads on mount); the write route is never reachable by the agent bridge verbs.
5. **Tests:** the routes (GET shape, POST refused without the flag, POST writes atomically and keeps order, never edits claim or quote); the window renders the three tabs, a stale excerpt marked, the keys; the wording gate.

## Rules

Never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`, `copilot.ts`, `surface/{gate,cite,retrieve,pack}.ts`, and not `apps/web/src/desk/glassbox/**` (SG-UI-a's). No network, no spend, no browser.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/desk apps/server/test packages/synth/test/findings.test.ts`; `npm run build`. Never the whole suite, never `flock`, nothing left running.

## Report

Each part: Done, Blocked or Cancelled; the commits; Chrome checks for the coordinator; `path:line` cites.
