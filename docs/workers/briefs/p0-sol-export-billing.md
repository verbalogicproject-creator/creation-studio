# Task: Phase 0 fixes D4 (export uses the page's revision), D1 (no billed search while typing), D2 (Create cost text), and the page half of D3

You are an implementation worker on Creation Studio (a private web DAW and media studio: Node 22 + tsx, Hono server, React 19 + Vite web app, vitest).
Infer the scope from this brief and do the whole job without asking questions.
Work only in this worktree (`../cs-sol`, branch `codex/p0-export-billing`). Commit after every finished item; end each commit message with
"Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>". Never push. Two other workers are changing other files at the same time: touch only the files listed under "Files you own".

## Read first

`CLAUDE.md`, `AGENTS.md`, `docs/reviews/implementation-plan-2026-10-11.md` (§2 defects table, §4 Phase 0), then the files below.

## The task

**P0.4 / D4: export must render the revision the page has, not an older saved one.**
- Today `POST /api/songs/:id/export` (`apps/server/src/synth.ts`, the `songRoutes.post("/:id/export"` handler) loads the saved song and renders it, while `apps/web/src/pages/Synth/parts/ExportSheet.tsx` only warns "Export renders the saved version" when the page has unsaved changes.
- Change it so that:
  - The export body carries the song revision the page has acknowledged (`revision`, an integer, optional for backwards compatibility; add it to the zod `ExportBody`).
  - The route compares it with the stored song's revision and answers **409** `{ error: "stale", saved: <n>, sent: <m> }` when they differ.
  - The sheet sends the revision. When the song has unsaved changes, it shows a **"Save, then export"** action that waits for the save to be acknowledged, then exports. Use the store's existing save/sync path: find how `saveBadge` and the sync code know about saved revisions; do not add a new save mechanism.
  - On a 409, the sheet says plainly that the song changed and offers the same action.
- Do not change `packages/synth/src/schema/**`, `commands.ts` or `validate.ts`. If the revision is not reachable without changing them, stop and say so in your report.

**P0.1 / D1: typing must never trigger a billed "by sound" search.**
- In `apps/web/src/pages/Library.tsx` the debounced effect calls `api.find` (a billed Gemini embedding) as soon as "By sound" is on and the query changes. The `indexing` counter also stays non-zero, so every later search re-sends `index: true`.
- Change it so that:
  - With "By sound" on, typing does nothing billable. A **"Search by sound"** button (and Enter in the field) runs `api.find` once, and the button shows the estimate where the API gives one.
  - "Find similar" (`like`) is also an explicit click (it is already a click; keep it at one call per click).
  - "Add them (about $x)" indexes exactly once: it sends `index: true` on that one request and the flag resets afterwards.
  - Plain text search (By sound off) stays free and automatic.
- Write a test (vitest + Testing Library, like the other `*.test.tsx` files under `apps/web/src`) that mocks `api` and proves:
  - typing with "By sound" on never calls `api.find`;
  - the explicit search calls it once;
  - `index: true` is sent only once after the "Add them" click.

**P0.2 / D2: the Create page must not say "nothing is charged" next to a billed button.**
- `apps/web/src/pages/Create.tsx` says "nothing is charged until you generate", but "Write prompts" is a billed Gemini call (`packages/prompt/src/index.ts`).
- Change the lede to state it plainly, and put the cost on the button, e.g. "Write prompts (about $0.00x)". Take the figure from the price data the app already has: look at how `money(m.usdPerCall)` and the server's estimate/prices work (`packages/core` prices, `/api/estimate`). Do not hard-code a guess.
- Add a small test.

**D3, the page half: deleting a used asset.**
- Another worker is making `DELETE /api/assets/:id` answer **409** with this exact body when anything still uses the asset:
  ```json
  { "error": "in_use", "refs": [ { "kind": "song" | "version" | "sound" | "kit" | "edit" | "parents", "id": "<id>", "label": "<human name>" } ] }
  ```
- In the web app, wherever an asset is deleted (find the callers of the delete API in `apps/web/src/api.ts` and the Library/TakeRow code), show that list plainly ("Used by: song "Psy roll", kit "Main"…") instead of a generic error, and keep the asset in the list.
- Write a test with a mocked 409.

## Files you own

- `apps/server/src/synth.ts` (the export route and `ExportBody` only)
- `apps/server/test/export.test.ts`
- `apps/web/src/pages/Synth/parts/ExportSheet.tsx`, `apps/web/src/pages/Synth/exportApi.ts`, `apps/web/src/pages/Synth/exportsheet.test.tsx`
- `apps/web/src/pages/Library.tsx`, `apps/web/src/pages/Create.tsx`, `apps/web/src/components/TakeRow.tsx`, `apps/web/src/api.ts`
- New test files next to these

If you truly need another file, keep the change minimal and name it in your report.

## Rules (non-negotiable)

1. Never spend money: no Lyria, TTS, image, embedding or other paid calls. Tests mock the API. No route that spends may answer a GET.
2. Never read, print or copy `.env`, `~/.codex/auth.json`, `~/.ssh` or any key.
3. Only the coordinator edits `packages/synth/src/schema/**`, `packages/synth/src/commands.ts` and `validate.ts`.
4. Touch only the files above. Never push, never force, never delete branches.
5. Tests never pin measured numbers.
6. User-facing text: plain, short, sentence case, active voice; say what a button does and what it costs.

## Gates (run before you finish)

`npm run typecheck`, `npm test`, `npm run build`. `npm ci` is already done; the network is off.

## Report

Plain prose: your commits (hash and subject), the files changed, the gate results with numbers (test files and tests passed and skipped), and anything you could not verify (for example, the save-then-export flow in a real browser).
