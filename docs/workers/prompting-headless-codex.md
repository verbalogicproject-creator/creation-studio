# Prompting headless Codex (`codex exec`): a reusable worker workflow

*Checked 2026-10-11 against the installed `codex-cli 0.162.1` (`codex exec --help`, `~/.codex/models_cache.json`) and OpenAI's docs ([non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [config sample](https://learn.chatgpt.com/docs/config-file/config-sample.md), [GPT-6 Astra guide](https://developers.openai.com/api/docs/guides/latest-model/gpt-6-astra.md)). First used for real on 2026-10-11: Astra wrote `docs/reviews/full-report-astra.md` (838 lines, ~15 min, read-only).*

Codex is signed in with the user's ChatGPT account (`codex login status` → "Logged in using ChatGPT"), so runs count against the ChatGPT plan's usage, not API dollars. Treat a long `xhigh`/`max` run as spending the user's quota: say which model and effort before launching anything big.

## 1. Models (what this account offers, from `models_cache.json`)

| Model | What OpenAI says | Efforts | Use it here for |
|---|---|---|---|
| `gpt-6-astra` | Frontier intelligence for the most demanding work | low … xhigh, max, ultra (default medium) | Whole-repo reviews, architecture, hard bugs, plans (`high`: the user, 2026-10-11, high is enough for reviews; `xhigh` only when asked) |
| `gpt-6.1-sol` | Latest workhorse for coding and everyday work (released 2026-09-29; near Astra on agentic coding at about a fifth of the price) | low … max, ultra (default **low**); no `none`/`minimal` | **Default implementation worker** (`high`; `xhigh` for tricky DSP/engine work) |
| `gpt-6-sol` | Previous-generation workhorse | low … ultra (default medium) | Fallback for 6.1 Sol |
| `gpt-6-luna` | Fast and affordable for easier tasks | low … max | Doc edits, mechanical refactors, test fixture updates (`medium`) |
| `gpt-reserve` | Fast, affordable agentic coding | low … max | Cheap scripted chores |
| `gpt-5.6-terra` | Older balanced model for straightforward work | low … xhigh, max, ultra | "Terra xhigh": a balanced second opinion or a cheaper careful review. **There is no GPT-6 Terra**; the GPT-6 family is Astra, Sol, Luna |
| `gpt-5.6-sol`, `gpt-5.6-luna`, `gpt-5.5` | Older generations | — | Only to compare behaviour |
| `codex-auto-review` | Codex's approval reviewer | — | Not a worker |

Every model also offers the `priority` service tier ("Fast": 2× speed, more usage). Re-check the list with: `python3 -c "import json;[print(m['slug']) for m in json.load(open('$HOME/.codex/models_cache.json'))['models']]"`.

**Effort guidance.** `low`/`medium` for mechanical work; `high` for normal features; `xhigh` for reviews and engine/DSP work; `max`/`ultra` only when the user asks (they burn quota fast). Effort is set with `-c model_reasoning_effort='"xhigh"'` (the value is TOML, hence the inner quotes).

## 2. The flags that matter

| Flag | Meaning |
|---|---|
| `-m <model>` | Model slug from the table |
| `-c key=value` | Any config override (TOML value): `model_reasoning_effort`, `web_search` (`"disabled" \| "cached" \| "indexed" \| "live"`), `model_verbosity` (`"low" \| "medium" \| "high"`) |
| `-s read-only \| workspace-write \| danger-full-access` | Sandbox. **Default is read-only.** Never use `danger-full-access` here |
| `-C <dir>` | Working root. Point it at a local clone (`../cs-<name>`) for writes |
| `--add-dir <dir>` | Extra writable directory |
| `-i <png>…` | Attach images (screenshots). Put `-i` **last**: it takes several values |
| `-o <file>` | Write the final message to a file (written by the CLI, so it works in read-only) |
| `--json` | JSONL event stream on stdout (for scripts) |
| `--output-schema <file>` | Force the final answer into a JSON Schema |
| `--ephemeral` | Don't save the session (then it can't be resumed) |
| `--skip-git-repo-check` | Run outside a git repo |
| prompt | From a file on stdin (`< prompt.md`); stdin piped together with an argument is appended as `<stdin>` |
| `codex exec resume --last "<follow-up>"` / `resume <SESSION_ID>` | Continue the same session (the session id is printed at the top of the progress log) |

Progress goes to **stderr**, only the final message to stdout: redirect stderr to a log you can `tail`.

## 3. Recipes

All recipes assume `export PATH=~/.local/bin:$PATH` and run from `~/Desktop/codex/my_project/creation-studio`. Run long ones with the Bash tool's `run_in_background: true`, and wait on the notification instead of polling.

**A. Read-only review or report (the Astra recipe).**
```bash
codex exec -m gpt-6-astra -c model_reasoning_effort='"high"' -c web_search='"live"' \
  -s read-only -C "$PWD" \
  -o "$PWD/docs/reviews/<name>.md" \
  -i shots/*.png \
  < docs/reviews/<name>-prompt.md > /tmp/claude-1000/<name>.out 2> /tmp/claude-1000/<name>.log
```
Screenshots: `node ~/pw/pc-desktop-shots.mjs <dir>` (server must be running).

**B. Implementation in a local clone (Sol as a worker).** Set up the clone as in `clones.md`, then:
```bash
codex exec -m gpt-6.1-sol -c model_reasoning_effort='"high"' \
  -s workspace-write -C ../cs-<task> \
  -o /tmp/claude-1000/<task>-report.md \
  < ../cs-<task>/docs/workers/briefs/<task>.md 2> /tmp/claude-1000/<task>.log
```
`workspace-write` blocks network by default (`[sandbox_workspace_write] network_access = false`), so `npm ci` must already be done. Tests, typecheck and build work offline.

**C. Structured result (for scripts or a quick triage).**
```bash
codex exec -m gpt-6-luna -c model_reasoning_effort='"medium"' -s read-only -C "$PWD" \
  --output-schema docs/workers/schemas/findings.json -o /tmp/claude-1000/findings.json < prompt.md
```

**D. Follow-up in the same session.** `codex exec resume --last "Now add section 9 on …"` (not with `--ephemeral`).

**E. Second-opinion review of a diff.** `codex exec review` (see `codex exec review --help`) or recipe A with the prompt "Review `git diff master...<branch>` for correctness …", Astra at `high` or Terra at `xhigh`.

## 4. Prompt template

GPT-6 models follow written instructions closely, ask for clarification more than older models, and default to heavy lists and tables. OpenAI's guide recommends telling them to infer scope and act, to do the authorised work before asking, and to write plain prose. Keep the same skeleton for every brief:

```markdown
# Task: <one line>

You are <a reviewer | an implementation worker> on Creation Studio (a private web DAW + media studio).
Infer the scope from this brief and do the whole job without asking questions. Make reasonable
assumptions; end with a finished edit or a named blocker plus one targeted question.
If you re-read or re-edit the same files without progress, or a command is denied, do not retry it:
try one other approach, then stop and report.
Today is 2026-10-11. Claim only what you read in the repo; say "not found" otherwise.
<Read-only: read and search freely; do not build, run servers or edit files. Your final message IS the deliverable.>
<Or clone: work only in <dir> (a local clone, docs/workers/clones.md). Codex cannot commit (its sandbox keeps .git read-only): leave the work uncommitted and list in the report the commits you would make, each subject ending with
 "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.>

## Read first
CLAUDE.md, AGENTS.md, HANDOFF.md, docs/reviews/implementation-plan-2026-10-11.md, <task files>.

## The task
<What to build or review, the plan item id (P0.3, INV-nnn, A#n), acceptance criteria.>

## Rules (from CLAUDE.md; non-negotiable)
- Never spend money: no Lyria/TTS/image/embedding calls, no route that spends may answer a GET.
- Only the coordinator edits packages/synth/src/schema/**, commands.ts, validate.ts: if you need a change there, stop and describe it.
- Measured numbers come from DSP; tests never pin measured numbers.
- Never print or read .env or ~/.codex/auth.json.
- <task-specific ownership: the files you may touch>
- Do not open a browser; say which checks need one.

## Quality
- Follow the codebase's existing patterns; search for an existing helper before adding one.
- No broad try/catch, no success-shaped fallbacks (returning something that looks fine after a failure), no silent early returns, no `as any`.
- Never revert changes you did not make; no `git commit --amend`, no `git reset --hard`, no `git checkout --`.

## Gates
npm run typecheck; npm test; npm run build; licence-audit --profile sellable (implementation only).

## Report
For each plan id: Done, Blocked (the reason and one question) or Cancelled; never promise later work.
<For a review: findings first, by severity, then open questions, then a short summary; say so if there are no findings.>
<For a worker: commits, files, gate numbers, anything unverified.>
Write plain, direct prose; lists only for parallel items; cite `path:line` (no line ranges) for every claim.
Example: "P0.4 Done: the export route answers 409 on a stale revision (apps/server/src/synth.ts:151); gates: typecheck clean, 134 files / 2,486 tests pass."
```

Do not ask the model for an upfront plan or progress messages: OpenAI's Codex guide warns this can end the run early (`docs/prompting/codex.md`, "Autonomy and persistence"). Design briefs add: "this brief overrides generic frontend advice; in-app work keeps the `styles.css` tokens and the codebase's patterns".

## 5. After the run (coordinator checklist)

1. `exit=0`? Read the log tail for errors.
2. Read the whole output (a report) or `git -C ../cs-<task> log --oneline master..` and the diff (a worker).
3. Verify the 2–3 claims that would change a decision yourself (as done for Astra's D1–D5).
4. Re-run the gates on the merge, not the worker's word.
5. Record the model, effort, duration and quality in this file's log below, so model choice improves over time.
6. After a weak run, `codex exec resume --last "What in the brief slowed you down or misled you? Suggest exact changes."` and fold the useful answers into this template (metaprompting, `docs/prompting/codex.md`).

## 6. Gotchas

- `-i` is variadic: put it after `-o`, or the prompt file name can be swallowed. Feeding the prompt on stdin avoids the problem.
- Reasoning-effort values must be quoted for TOML: `-c model_reasoning_effort='"xhigh"'`.
- Read-only means the model can't run `npm test`; ask it to say "not run" rather than guess.
- A review's claims about the docs may be stale; it reads what is committed. Commit before launching.
- **Use a clone, not a worktree (verified 2026-10-11):** in a worktree, commits fail even with `--add-dir <main>/.git` (the sandbox exposes it read-only; `index.lock` cannot be created). See `clones.md`. Old note: a worktree's git data lives in `<main>/.git/worktrees/<name>`, outside `-C`. Without `--add-dir "<main>/.git"` the sandbox blocks `git commit`. (Unverified on this machine until the first Codex worker run; if it still fails, let the worker leave changes uncommitted and commit them yourself.)
- `--full-auto` is deprecated; use `-s workspace-write`.
- Approval in `exec` is `never` (it doesn't prompt); the sandbox is the only fence. Keep secrets out of worktrees (`.env` is git-ignored, so new worktrees don't have it).

## 7. Run log

| Date | Model / effort | Task | Duration | Verdict |
|---|---|---|---|---|
| 2026-10-11 | gpt-6-astra / xhigh, web live, read-only, 21 screenshots | Full desktop DAW review | ~15 min | Excellent: 838 lines, file-cited; 3 of 3 checked spending/data claims were true |
| 2026-10-11 | gpt-6.1-sol / xhigh, workspace-write, local clone | Plugin family bake-off entry (Pro EQ, Pro Filter, kit, DESIGN.md) | ~25 min | Good: 0 page errors, sharp at 200 %, complete state matrix and parameter coverage; brief tells slipped through (middle dots, 15 native selects); four parts adopted into the spec. Left uncommitted as told |
| 2026-10-11 | gpt-6-astra / xhigh, read-only | DK0 review of `how-it-works-2026-10-11.md` (455 lines, `docs/reviews/dk0-astra-review.md`) | ~20 min | Excellent: 11 blockers in the contracts, all file-cited; 2 of 2 checked claims true (WAM descriptors have no ports; the live engine is summed apart). Effort is `high` from now on (the user) |
| 2026-10-11 | gpt-6.1-sol / high, workspace-write, local clone | DK2 A: Phase 1 persistence (journal, render jobs, versions, `.csp`/`.cspz` routes, CLI, MCP, Project window) | ~2.5 h | Very good: four parts done, clean ownership (one named two-line exception), merged with no conflicts; 165/165 files passed on the merge. Its sandbox could not run the whole suite (`ffprobe` denied), so workers run focused tests from now on |
| 2026-10-11 | gpt-6.1-sol / high, workspace-write, local clone | DK2 B: the desk shell (tokens, window manager, commands, palette, browser, grid helpers) | ~2 h | Very good: four parts done, one precise question (the reconcile hookup), merged with no conflicts. It left a test run inside `flock` with a stuck `ffmpeg` that held the shared lock for about 25 min: workers never `flock` from now on |
| 2026-10-12 | gpt-6.1-sol / medium, local clone | DK3 lane M (CLI and MCP catch up) | ~1 h, 72k tokens | Very good and cheap: `medium` suits mechanical lanes |
| 2026-10-12 | gpt-6.1-sol / high and medium; gpt-5.6-terra / xhigh; local clones | DK3 A and B, IF faces (FM and Lite on Terra), DK4 A, B1 (Terra), B2, save-presets, the DK5 token pass | 1–3 h each | Good. Recurring misses fixed at merge: middle dots, hard-coded colours, tests pinned to counts. Gap-checked briefs kept every lane moving |
| 2026-10-12 | gpt-6.1-sol / high, local clone | L1 and L2 (the local model and the Copilot) | ~2 h | Good: 28 files, guarded routes, a validated schema. One logic bug (a refusal was sent back for repair) and a test outdated by FX0. Its whole report landed in the README (moved to `docs/reviews/l1-l2-report.md`): briefs should say where the report goes |
| 2026-10-12 | gpt-6.1-sol / high, local clone | DK4 C (the cable layer and the parameter menu) | ~2 h | Good: one undo per action, clipping under windows. Chrome found the focus bug (Ctrl+Z ignored after the menu closed); colours were hard-coded |
| 2026-10-12 | gpt-6.1-sol / medium, local clone | Grok's DK4 Minors 5–12 | ~40 min | Very good: all 8 fixed with regression tests |
| 2026-10-12 | gpt-6.1-sol / high | WT1 (the wavetable instrument) | — | Interrupted by a PC freeze (a local model loaded on the CPU beside it). The work was saved as a WIP commit and resumed with a "continue" brief |
| 2026-10-12 | gpt-6.1-sol / high | FX1 (the Psy FX instrument), first run | ~10 min | Stopped: "Selected model is at capacity". Resumed with a "continue" brief; for the next failure, fall back to `gpt-6-sol` |
| 2026-10-14 to 2026-10-16 | gpt-6.1-sol / high; gpt-5.6-terra / xhigh; local clones | Oracle C2 lanes; DAW Wave 1 lanes D1 and O1 (Sol), O2 (Terra); DAW Wave 2 lane A arranging (Sol, `../cs-arrange`), lane B audio onto the playlist (Terra, `../cs-audio-insert`), lane C hum into the roll (Sol, `../cs-hum`) | not recorded | All merged by the coordinator (`git log --oneline 6fe214f..HEAD`; reports in `docs/workers/reports/`). Wave 2 gate fixes found in Chrome by the coordinator: Bake to tempo patched `stretch` to undefined (JSON drops it), a Voice take aborted itself when the engine was starting, a second range drag became a native text drag. Durations and tokens were not logged |
