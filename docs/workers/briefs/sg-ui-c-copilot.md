# Task: SG-UI-c, the grounded Copilot window from the approved design. GPT-5.6 Terra `xhigh`, clone `../cs-sgui-c`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19, zustand, a desk of floating windows). **The design is approved by the user:** `docs/design/glassbox/copilot.html` (+ `glassbox.css`, `glassbox.js`, `NOTES.md`). Rebuild the desk Copilot window to it, faithfully.
- **Where:** only `../cs-sgui-c` (branch `codex/sgui-c`). **Commits:** list them ("Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>"); never push. **Gaps:** never stop for one; report only to the `-o` file.

## What exists (master)

- The window: `apps/web/src/desk/windows/copilot.tsx` (`CopilotContent`), its model `apps/web/src/desk/copilot/model.ts` (`proposeCurrent(context)`, `applyPreview`, `discardPreview`, `setProvider`, the provider switch local Qwen / Claude Haiku 5.5, `workspaceCopilotContext()`), `copilot.css`, tests `copilot.test.tsx`.
- **The result shapes** (from `packages/synth/src/node/copilot.ts` `CopilotResult`; examples in `docs/workers/reports/sg3.md`):
  - success `{ commands, explanation, receipt: { hits, parts, packedIds, dropped }, cites: { [commandIndex]: string[] } }`;
  - withheld `{ problem, kind: "withheld", proposal: { commands, explanation }, unresolved, cites, unpacked?, findings? }`;
  - noop `{ problem, kind: "noop", code: "already_done" | "unsupported" | "out_of_scope" | "insufficient_evidence" }`;
  - clarify `{ problem, kind: "clarify", candidates: Hit[] }`;
  - a plain refusal `{ problem, findings? }`.
  A hit is `{ id, name, type, signals: { exact, text, graph, context? }, rank, admitted }`; `parts` are token counts by `rules, song, modules, findings, ops, request`.
- Shared parts from SG-UI-a (a parallel lane; may not be merged yet): `apps/web/src/desk/glassbox/FactChip.tsx` `FactChip({ id, name, status?, missing?, hideType?, onOpen? })`, `StatusMark({ status })`, `openGlassbox(nodeId)`. Import them through a small local module that falls back to stand-ins with the same props when the files are absent (the findings lane did this in `apps/web/src/desk/findings/parts.tsx`: copy that approach), so either merge order works.

## The task

1. **The window, as in the mockup:** the request field with Ask; the provider switch (keep it); "Grounded on" chips from the receipt's packed hits (type bar, status shape for findings, a click opens the Glassbox); the outcome drawn four ways:
   - **Proposal:** numbered steps in plain words (`describeProposal`), each with its cite chips; "Apply N changes" and Discard; one undo step on Apply (unchanged path).
   - **Clarify:** the candidates as buttons; a click re-asks with the candidate named (request text plus the candidate's name), never calls the model before that.
   - **Nothing to do:** the reason, its code in plain words, and an Open key when a cite names a window or node.
   - **Withheld:** the proposal struck through, the reason, missing names as struck chips, the finding chip ("LABS §71" for a finding sourced from LABS: the section comes from the finding's evidence), Ask again and Discard.
2. **The receipt tape** behind a fold: the prompt budget as one tape split by `parts` (7,900 for local, 32,000 for the cloud: read the provider), the room left striped; hovering a segment lights its chips and back; the retrieved table (exact, text, graph, context, rank, packed or over budget from `dropped`).
3. **Journeys:** an ask is a `command` journey with stages `retrieve`, `gate`, `model`, `cite`, `validate` filled from the result's shape (clarify stops at `gate`, withheld breaks at `cite` or `validate`).
4. **Wording and tokens:** desk tokens only, no native select, no middle dots, sentence case (the wording gate `apps/web/src/desk/wording.test.ts`); visible focus; the whole window works by keyboard.
5. **Tests** (react-dom/server renders and pure helpers): each of the five shapes renders its outcome; cite chips per step; the tape's parts add up and the limit follows the provider; clarify re-ask builds the right request; the journey stages per shape; the wording gate passes.

## Rules

Never `packages/**` (this lane is the page only), never `apps/web/src/desk/glassbox/**` (SG-UI-a), never `apps/web/src/desk/findings/**`; no network, no spend, no model calls (tests use fixtures of the shapes above). Regenerate `apps/web/public/sag-surface.json` with `UPDATE_SAG_SURFACE=1` once at the end if the window's controls change ids.

## Gates

`npm run typecheck`; `npx tsc -p apps/web --noEmit`; `npx vitest run apps/web/src/desk`; `npm run build`. Never the whole suite, never `flock`, no browser, nothing left running.

## Report

Parts 1–5: Done, Blocked or Cancelled; where the build departs from the mockup and why; Chrome checks for the coordinator; the commits; `path:line` cites.
