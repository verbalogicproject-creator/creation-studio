# Task: DK5 Detach: a desk window in its own browser window, for a second monitor. Sonnet, clone `../cs-detach`

You are a Sonnet implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-detach` (branch `claude/detach`).
- **Commits:** commit after each part ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"). Never push.
- **Gaps:** never stop for one gap.

## What exists

- **The desk:** `apps/web/src/desk/` (`Desk.tsx`, `Window.tsx`, `workspace.ts`, `bodies.ts`, `desk.css`).
- **The window title bar** has a disabled "Detach" button (`Window.tsx`, "Detach comes later").
- **`WindowState.detached`** already exists (`packages/synth/src/schema/workspace.ts`: "a window detached into its own browser window, spec §6 step 7").
- **The spec:** `docs/design/workspace-spec.md` §6 step 7.

## The approach (decided)

**A React portal into a `window.open` popup.** The popup has no app of its own: the main page renders the window's body into the popup's document with `createPortal`. So the stores, the engine and the session are the same objects; nothing is synced, and audio keeps playing in the main page.
- Copy the page's stylesheets into the popup (every `<link rel=stylesheet>` and `<style>`, plus the fonts), and keep them in step if Vite injects more (a `MutationObserver` on the main `<head>`).
- The popup's `document.body` gets the `.desk` class, so the tokens apply.

## The task

1. **Detach and return:**
   - Detach opens a popup sized to the window (`window.open('', id, 'width=…,height=…')`), sets `detached: true` in the workspace, and the desk shows a slim placeholder bar in the window's place: "Shown in its own window", with "Bring back".
   - Closing the popup (its `pagehide` or `beforeunload`), or Bring back, returns it (`detached: false`).
   - Closing the main page closes the popups.
   - A refused popup (a blocker) leaves the window in place and says why in the desk's notice line.
2. **Inside the popup:**
   - the body fills it and resizes with it;
   - its title is the window's title;
   - keys typed in the popup reach the desk's command keys (Space plays, Ctrl+Z undoes): add the same keydown handler to the popup's document;
   - pointer gestures and `ResizeObserver` work: use the popup's `window` where code reads `window` or `document` globals. Find the places in the bodies that would break (`document.addEventListener`, `window.devicePixelRatio`, `requestAnimationFrame`, `matchMedia`) and make them use the element's `ownerDocument.defaultView`. List each change.
3. **Reload:** a reload with `detached: true` in the saved workspace can't reopen popups (browsers block them without a tap). The window comes back docked, and the placeholder offers "Open in its own window" with one click.
4. **Tests** (no DOM environment: test the pure parts):
   - the workspace detach and attach transitions;
   - the reload rule;
   - the stylesheet-copy function against a fake document;
   - the key forwarding helper.

## Files you own

- New: `apps/web/src/desk/detach.ts(x)`.
- Edit: `Window.tsx`, `Desk.tsx`, `workspace.ts` (detach actions only), `desk.css`.
- Minimal `ownerDocument` fixes in kit components (`packages/plugin-ui/src/kit/*`) or desk bodies where they break in a popup (list them).
- Their tests.
- Not `schema/**`.

## Gates

- `npx tsc -p apps/web --noEmit`, `npm run typecheck`, `npx vitest run apps/web/src/desk packages/plugin-ui`, and `npm run build` at the end.
- Never the whole suite, never `flock`, no browser (list the Chrome checks for the coordinator).
- Follow `docs/workers/rules.txt`.

## Report

- Parts 1–4: Done, Blocked or Cancelled.
- The commits.
- The files.
- Every `ownerDocument` change.
- The gates.
- The Chrome checks.
