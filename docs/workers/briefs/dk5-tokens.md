# Task: DK5, the workspace-token pass for the other pages (Create, Edit, Studio, Voice, Projects, Costs, Library), Sol `medium`, clone `../cs-dk5-tokens`

You are an implementation worker on Creation Studio, a private media studio (React 19, Vite).
- **Where:** work only in `../cs-dk5-tokens` (branch `codex/dk5-tokens`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop the lane for one gap.

## The job

The desk (`?desk=1`, the Synth tab) uses the workspace tokens and IBM Plex (`apps/web/src/desk/desk.css`, from `docs/design/workspace-spec.md` §1). The app's other pages still use the older `--cs-*` look (`apps/web/src/styles.css`). Bring those pages into the same look so the studio reads as one product: Create, Edit, Studio, Voice, Projects, Costs, Library (`apps/web/src/pages/*.tsx`).

## Read only this

- `docs/design/workspace-spec.md` §1 (the tokens, type scale and states) and §5 (the empty and error states, the words).
- `apps/web/src/desk/desk.css` (the tokens in use, and how `.desk` aliases the old `--cs-*` variables).
- `apps/web/src/styles.css` (today's page styles and the `--cs-*` variables).
- `apps/web/src/App.tsx` (how the pages mount).

## The task

1. **One token layer for the pages:**
   - a `.studio` scope (or `:root` if that is cleaner and the Synth phone page stays unchanged) with the workspace tokens and IBM Plex 400/500/600;
   - the `--cs-*` variables aliased to them, so existing markup follows without rewriting every class.
   - **The Synth phone page** (`pages/Synth/`) and the plugin faces (`.pf`) **must not change look.** Check that their scopes are untouched.
2. **Per page:**
   - sentence case;
   - tabular figures;
   - visible `:focus-visible`;
   - motion behind `prefers-reduced-motion`;
   - contrast at least 4.5:1;
   - no native `<select>` where a segmented control fits (use the desk's choice control, `apps/web/src/desk/editors/Choice.tsx`, or keep a select and list it);
   - no middle dots as separators, no all-caps labels, no `→` on buttons;
   - the spec §5 empty and error states (plain words, a next action).
3. **Keep every page's logic and tests.** Change markup only where needed. Every existing test of those pages passes unchanged, or is updated only for words you changed on purpose (list each).

## Files you own

`apps/web/src/styles.css`, `apps/web/src/pages/{Create,Edit,Studio,Voice,Projects,Costs,Library}.tsx` and their tests, and new CSS files under `apps/web/src/pages/`. Nothing in `pages/Synth/**`, `desk/**` or `packages/**`.

## Gates

- `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/pages/*.test.tsx`, and `npm run build`.
- Never the whole suite, never `flock`, no browser (list the Chrome checks).
- Follow `docs/workers/rules.txt`.

## Report

- Parts 1–3: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The files.
- The gate results.
- Every word changed.
- The Chrome checks.
