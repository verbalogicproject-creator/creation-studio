# SG-UI-a: Glassbox implementation report

Implemented only in `cs-sgui-a`, branch `codex/sgui-a`. No push, browser, server, network call or spending operation was performed. All requested gates pass.

| Part | State | Evidence |
|---|---|---|
| 1. Local GET routes | Done | `apps/server/src/surface.ts:14` bounds/validates queries; `:50` refuses non-GET methods; `:55`, `:67`, `:75` implement search, node and integrity. Mounted after the existing guards at `apps/server/src/app.ts:304`. |
| 2. Desk window | Done | `apps/web/src/desk/registry.ts:30`, `windows/glassbox.tsx:18` register the window and body. Search receipts at `windows/glassbox.tsx:50`; node source/status/summary and edge groups at `:60`; approved SVG arcs at `:73`; integrity at `:83`. Candidate edges are hidden by default and dashed with their recorded confidence when shown. |
| 3. Shared chip and mark | Done | Created first. `apps/web/src/desk/glassbox/FactChip.tsx:5` preserves the requested props; `StatusMark.tsx:10` renders all five approved shapes with accessible status words. Both load shared token-based styling. |
| 4. External node opener | Done | `apps/web/src/desk/workspace.ts:142` exports `openGlassbox(nodeId)`, updates UI selection and opens/restores/focuses the single window. Shared chips call it by default. Graph identities are not put into song node-address schemas. |
| 5. Journeys | Done | `apps/web/src/desk/glassbox/useSurfaceRead.ts:10` begins a `command` journey; `:18` records `query`; `:33` records `render` after React commits the matching response. Obsolete requests are aborted and their journeys ended. |
| 6. Tests and gates | Done | `apps/server/test/surface.test.ts:10`, `apps/web/src/desk/glassbox/glassbox.test.tsx:17`, `parts.test.tsx:6`. Actual guarded routes, provenance, real song instances, no provider fetch, receipts, candidate filtering, edge grouping, integrity order, five status marks, missing chips, opener and bounded SAG identities are covered. Wording gate passes. |

All paths in the table's abbreviated web entries are under `apps/web/src/desk/`.

Validation:

- `npm run typecheck`: pass.
- `npx tsc -p apps/web --noEmit`: pass.
- `npx vitest run apps/web/src/desk apps/server/test packages/synth/test/surface-*.test.ts`: **74 files, 596 tests pass**, 82.85 seconds. No whole-suite run.
- `npm run build`: pass. Vite reports the existing History static/dynamic import warning and large-chunk advisories.
- Sellable licence audit: pass using `node --import tsx packages/cli/src/index.ts licence-audit --profile sellable`. The npm/tsx CLI launcher first hit the sandbox's IPC-socket restriction; direct Node loading completed the same audit without a socket.
- `git diff --check`: pass.
- Regenerated `apps/web/public/sag-surface.json` once, with `UPDATE_SAG_SURFACE=1`; then deliberately regenerated `packages/synth/surface-graph.json` with `UPDATE_SURFACE_GRAPH=1`. The graph hashes the complete SAG declaration, so changing SAG necessarily updates the associated semantic hashes. The graph determinism and drift gate passes.

SAG declares `w:glassbox`, its Windows-menu command and bounded Glassbox controls (`apps/web/src/desk/sag/surface.ts:25`). The local-only mount joins the agent allowlist (`sag/windows.ts:7`); its auxiliary identities resolve through the audited opener (`sag/live.ts:129`, `sag/known.ts:7`). Handoff and inspection findings are recorded at `HANDOFF.md:128` and `LABS.md:1071`. No protected synth schema, command, validator, Copilot, gate or citation implementation was changed.

Departures from the mockup:

- The real desk supplies the title bar, move/resize/minimise/close and Detach behavior. The standalone preview's bench note, navigation links and illustrative sample-count subtitle are omitted.
- Receipts also show context, as requested. Results and excerpts are actual local data rather than the mockup's hand-written examples. Node headers explicitly show admission and inclusive source lines; verified excerpts are collapsible below the groups.
- Candidate confidence comes from the edge. A name-only candidate with confidence `0.6` renders `0.6`; reviewed finding candidates in the current artifact have confidence `1`, which remains `1`. Admission and confidence are separate facts.
- The narrow layout uses the window's container width rather than the whole viewport width, so resizing a desk window can stack its search and node panes. Long source hashes wrap; chip labels may wrap to fit real graph names.
- Inspection can show stale evidence even when the strict loader refuses the artifact. This fallback is confined to node/integrity reads; search still fails closed. See `apps/server/src/surface.ts:24`.

Coordinator Chrome checks, not run by this worker:

1. Start/restart the coordinator server with this server code and the built web assets. It is safe to test once that server is running; this worker leaves nothing running. On the Browser checks song, open Windows → Glassbox; check the approved split layout and resize below 760 px.
2. Search `comp key`, then an exact graph id and an absent phrase. Verify exact/text/one-hop/context receipts, rank, selection and readable long source hashes. Open a song-instance parameter returned by search.
3. Click a chip, a neighbour dot and keyboard Enter/Space on a dot. From another window call the shared opener. Confirm one Glassbox window opens/restores on that node, including while the Integrity view was selected. Test Detach/Bring back.
4. Toggle Admitted/With candidates on a node with candidate edges. Verify candidate chips and cables are dashed, their real confidence is shown, and toggling back hides them. Inspect findings of all five statuses and the verified excerpt fold.
5. Open Integrity and check error-before-warning order and subjects. Open Journeys and confirm successful search and node-open `command` journeys contain `query` then `render`. Enter queries rapidly and confirm obsolete responses do not replace the newest one.
6. Use the dev bridge to open `w:glassbox` and click the declared candidate/integrity controls. Verify only local `/api/surface/*` GETs occur. Browser appearance, pointer behavior and runtime journey ordering remain unverified until these checks.

Commits: **Blocked, none created.** The provided sandbox mounts `.git` read-only; the first finished-step `git add` failed with `Unable to create .../.git/index.lock: Read-only file system`. Work continued through all implementation and validation. No sandbox escape or permission request was attempted. The coordinator must stage and commit the changes, including the new untracked implementation/test/report files, before merging.

Suggested commit subject: `SG-UI-a: build Glassbox inspection routes and desk window`.

Required trailer:

```text
Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>
```
