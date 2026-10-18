# Prompting headless Grok Build (`grok`): a reusable worker workflow

*Checked 2026-10-11 against the installed `grok 1.0.50 (c58f321264ba)` (`grok --help`) and xAI's docs ([CLI reference](https://docs.x.ai/build/cli/reference), [headless & scripting](https://docs.x.ai/build/cli/headless-scripting), [sandbox](https://docs.x.ai/build/features/sandbox), [overview](https://docs.x.ai/build/overview)). Signed in by the user on 2026-10-11 (grok.com account).*

Grok Build is xAI's terminal coding agent (announced 2026-05-25, early beta for SuperGrok and X Premium+ subscribers). Installed at `~/.grok/bin/grok`, linked as `~/.local/bin/grok`. Its installer also created `~/.local/bin/agent` → grok; remove that link if another tool needs the name `agent`. Config: `~/.grok/config.toml`. For scripts without a browser, auth can come from `GROK_CODE_XAI_API_KEY="xai-..."` (an API key bills the xAI account; the subscription sign-in uses the plan).

## 1. Models (from `grok models`, Pro account, 2026-10-11)

| Model | Use it here for |
|---|---|
| `grok-4.7` (default) | Everything: reviews at `xhigh`, implementation at `high` |
| `grok-4.7-build-fast` | Quick checks and smoke tests |
| `grok-4.6`, `grok-4.5` | Older; comparison only |

Guides mention `grok-build-0.1`; this account does not list it. Re-run `grok models` after `grok update`.

**Effort.** `--reasoning-effort <EFFORT>` (alias `--effort`). xAI documents the levels `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, but a model accepts only the ones it advertises. Start at `high` for implementation, `xhigh` for reviews.

## 2. The flags that matter (from the installed `--help`)

| Flag | Meaning |
|---|---|
| `-p, --single <PROMPT>` | One turn, prints the response, exits (headless) |
| `--prompt-file <PATH>` | Headless prompt from a file (use this for briefs) |
| `--prompt-json <JSON>` | Prompt as JSON content blocks (images etc.) |
| `--output-format plain \| json \| streaming-json \| streaming-messages-json` | Headless output (default plain) |
| `--json-schema <SCHEMA>` | Constrain the final answer (implies json) |
| `-m, --model <MODEL>` / `--reasoning-effort <E>` | Model and effort |
| `--cwd <DIR>` | Working directory |
| `--worktree[=<NAME>]` / `--ref <REF>` | Start in a new git worktree (Grok-managed; see §5) |
| `--sandbox <PROFILE>` (env `GROK_SANDBOX`) | `read-only` (writes only `~/.grok` and temp, **no network**), `strict` (writes CWD + `~/.grok` + temp, **no network**), `workspace` (writes CWD, network on), `devbox`, `off` |
| `--permission-mode default \| acceptEdits \| auto \| dontAsk \| bypassPermissions \| plan` | Whether tool calls run without asking |
| `--allow <RULE>` / `--deny <RULE>` / `--tools` / `--disallowed-tools` | Permission rules and tool lists (Claude-Code-style names: `--allowedTools` / `--disallowedTools` aliases) |
| `--always-approve` (alias `--yolo`) | Approve everything: only together with a `strict` sandbox in a throwaway worktree |
| `--max-turns <N>` | Bound the run |
| `--rules <TEXT>` | Extra rules appended to the system prompt (good for our non-negotiables) |
| `--disable-web-search` | No web tools |
| `--no-subagents`, `--no-plan` | Keep it a single agent / no plan mode |
| `-r, --resume [ID]`, `-c, --continue`, `-s, --session-id <UUID>` | Resume or name sessions |
| `grok usage` | Token and cost usage of a session |

**Permissions vs sandbox** (xAI): "Permissions gate whether a tool call runs; the sandbox limits what an approved call can do." For headless work use both: a sandbox profile and a permission mode.

## 3. Recipes

Assume `export PATH=~/.local/bin:$PATH`, run from `~/Desktop/codex/my_project/creation-studio`, and launch long runs in the background.

**A. Read-only review or report.**
```bash
grok --cwd "$PWD" --sandbox read-only --permission-mode plan \
  -m grok-4.7 --reasoning-effort xhigh --max-turns 200 \
  --prompt-file docs/reviews/<name>-prompt.md --output-format plain \
  > docs/reviews/<name>.md 2> /tmp/claude-1000/<name>.log
```
`plan` mode keeps it from editing; `read-only` also blocks network, so add nothing that needs the web, or use `--sandbox strict` + `--permission-mode plan` if it should search. With `--output-format json` the answer is in `text`, which can start with a one-line preamble ("I'll read …"): strip it, or ask the brief to begin the report with its `#` heading and cut everything before it.

**B. Implementation in a local clone** (set up as in `clones.md`; see §5 on headless permissions before choosing this).
```bash
grok --cwd ../cs-<task> --sandbox strict --permission-mode acceptEdits \
  --allow "Bash(npm run *)" --allow "Bash(npx vitest *)" --allow "Bash(git add *)" --allow "Bash(git commit *)" \
  --deny "Bash(git push *)" --deny "Read(**/.env)" \
  -m grok-4.7 --reasoning-effort high --max-turns 300 \
  --rules "$(cat docs/workers/rules.txt)" \
  -p "$(cat ../cs-<task>/docs/workers/briefs/<task>.md)" --output-format json \
  > /tmp/claude-1000/<task>.json 2> /tmp/claude-1000/<task>.log
```
Rule syntax above follows the Claude-Code-style aliases the CLI advertises; **verify the exact rule grammar on the first run** (`grok inspect` shows the discovered configuration) and fix this recipe. `strict` blocks network, so `npm ci` must be done beforehand; commits write to the main repo's `.git/worktrees/`, which `strict` may block (same caveat as Codex: if so, commit for the worker).

**C. Structured triage.** `grok -p "<question>" --json-schema '<schema>' --sandbox read-only --cwd "$PWD"`.

**D. Follow-up.** `grok --resume <SESSION_ID> -p "<follow-up>"` or `grok -c -p "…"` in the same `--cwd`.

## 4. Prompt template

Use the same skeleton as `prompting-headless-codex.md` §4 (task line, "infer scope and act without asking", read-first list, task with plan item id, the rules list, gates, report format), and in addition:

- Put the non-negotiable rules in `--rules` as well as in the brief, so they sit in the system prompt.
- Include the codex skeleton's stop rule (a denied command must not be retried; it cancels the run here, §5) and the Quality section.
- Name the files the worker may touch; Grok spawns subagents by default (`--no-subagents` keeps a small task single-threaded and cheaper).
- Ask for the commit trailer `Co-Authored-By: Grok Build <noreply@x.ai>`.
- Ask for a final report in plain prose with file paths; with `--output-format json` the report is in the JSON result.

## 5. Gotchas

- `--worktree` makes Grok-managed worktrees; our convention is `../cs-<name>` with its own `npm ci` and server port. Prefer `--cwd ../cs-<name>` so the coordinator's tooling finds it.
- Headless defaults: without a permission mode that allows edits, write tools may stop the run; check the JSON result for a waiting/denied state, not just the exit code.
- `read-only` and `strict` block network: no `npm install`, no web search.
- Keep `bypassPermissions` / `--always-approve` for throwaway containers only; this PC holds `~/.codex/auth.json`, `~/.ssh`, and `.env`.
- The beta changes quickly (`grok update`); re-check `grok --help` before relying on a flag.

- **Headless permissions cancel the run (verified 2026-10-11).** Any tool call that would need approval ends the turn with `stopReason: "cancelled"` (`cancellation_category: permission_cancelled` in `~/.grok/sessions/<cwd>/<id>/events.jsonl`); `--permission-mode auto` and `dontAsk` do the same. `--allow "Bash(x *)"` rules match simple commands, but a compound command (`grep … | head`, `&&`, quotes with `\|`) is cancelled even when every part is allowed. Implementation runs therefore need either `--always-approve` inside `--sandbox strict` (requires the user's explicit OK each time) or another worker. Read-only reviews with file tools only are unaffected.
- **The strict sandbox cannot read outside `--cwd`** (Landlock): `--prompt-file` from the main checkout fails with "Permission denied"; pass the brief inline with `-p "$(cat brief.md)"`. `rg` is not installed on this PC.
- **Account:** the first sign-in used a Free-tier account and hit "free Grok Build usage limit" after a few runs; the Pro account (re-signed 2026-10-11) lists `grok-4.7`, `grok-4.7-build-fast`, `grok-4.6`, `grok-4.5`.

- **Grok as a writer without `--always-approve` (Wave 3 task G, 2026-10-18, grok 1.0.52): not adopted.** Seven trial runs in a throwaway clone (`../cs-grok-trial`) with `--permission-mode dontAsk` (deny by default) and narrow `--allow` rules, under a clone-local custom sandbox profile (`.grok/sandbox.toml` in the clone: `extends = "strict"`, `restrict_network = true`, `read_only` = the Node install `~/.local/opt/node` and `~/.local/bin` (strict cannot run `npm`/`npx` without them), `deny` = `**/.env`, `**/*.pem`, `**/*.key`, `**/auth.json`). Found:
  - **Works:** file edits inside the clone (`--allow 'Edit(./**)'`), and simple allowed commands: `npx vitest run …` and `npm run typecheck` pass inside the sandbox.
  - **Fails 1: any git command** is "deferred to confirmation floor" (debug log), so it is cancelled even with `--allow 'Bash(git add *)'`: Grok's own git discovery cannot read `~/.gitconfig` under strict (its credential helper is a `!` command), and a sandbox `read_only` entry must be a directory (a file entry stops the sandbox from starting). Grok cannot commit; like Codex, the coordinator commits after reading the diff.
  - **Fails 2: a chained command** (`git status --short && git diff --stat`) is cancelled though every part is allowed (the docs say allow rules are conjunctive; 1.0.52 still cancels).
  - **Fails 3: a denied call ends the whole run** (`stopReason: cancelled`) instead of being reported back to the model: one stray read outside the clone (`../creation-studio/CLAUDE.md`) stopped the boundary probe after 2 turns. A writer run therefore dies at its first unplanned call, which makes it fragile for real lanes.
  - **The boundary held:** no file appeared outside the clone in any run. Strict still allows writes to `/tmp` and `/var/tmp`.
  - **Verdict:** Grok stays a read-only reviewer. Revisit when a denied call is reported to the model instead of cancelling the run (watch the CHANGELOG in `~/.grok/CHANGELOG.md`). A narrow "edit files only, no shell" lane would work today but gives nothing Codex or Sonnet does not.
  - **Watch the global default:** `~/.grok/config.toml` has `[ui] permission_mode = "always-approve"`, so an interactive `grok` session, or a headless run without `--permission-mode`, approves everything. Always pass `--permission-mode` (plan for reviews) and a `--sandbox`; to lock it off, the user can set `[ui] disable_bypass_permissions_mode = true` in `~/.grok/requirements.toml`.

## 6. Run log

| Date | Model / effort | Task | Duration | Verdict |
|---|---|---|---|---|
| 2026-10-11 | grok-4.7 / medium, `--sandbox read-only --permission-mode plan --no-subagents`, json | Smoke test: quote two CLAUDE.md rules | 10 s, 2 turns | Correct; JSON keys `text` (includes a one-line preamble), `stopReason`, `sessionId`, `num_turns`, `usage`, `total_cost_usd` (0.049 reported; whether a subscription sign-in is charged is unverified, so watch `grok usage`) |
| 2026-10-11 | grok-4.7 / high, strict + acceptEdits + allow rules | P0.3/P0.5 (D3, D5) | 5 attempts, 15–106 s each | Failed on permissions every time (see §5); task moved to GPT-6.1 Sol. No files changed |
| 2026-10-12 | grok-4.7 / medium, `--sandbox read-only --permission-mode plan --no-subagents --rules "$(cat docs/workers/rules.txt)"`, json | DK4 review of the desk merges (`docs/workers/briefs/grok-dk4-review.md`) | ~15 min | **Very useful:** 4 real Major bugs (gesture nesting, open gestures on dispose, Drum Kit media identity, minimised frames) and 8 Minors, all confirmed and fixed. Reviews after each merge wave became a rule |
| 2026-10-12 | grok-4.7 / medium, same flags but no `--rules` and `--max-turns 200` | DK5 review | 3 turns | **Stopped early** (`stopReason: cancelled`, plain output held only its preamble): it said it was "starting with the review skill", a tool that headless plan mode cancels. Rerun with `--rules` and "read the files directly; do not invoke any skill or plan tool" in the brief |
| 2026-10-12 | grok-4.7 / medium, `--rules <file path>`, no `--no-subagents`, plain, `--max-turns 200` and `300` | SG wave review | 2 runs | **Both stopped after the preamble** (plain output held only "I'll review…"; exit 0). Same cause as the DK5 row: the working recipe is DK4's (`--no-subagents`, `--rules "$(cat …)"` as text, `--output-format json`). Re-run with it |
| 2026-10-13 | grok-4.7 / medium, plain, no `--no-subagents`, no `--rules` | FX-wave review, first try | 2 turns | **Stopped after the preamble again** (the plain recipe A; the DK5/SG rows already say why). Recipe A should be read as superseded by the DK4 flags below |
| 2026-10-13 | grok-4.7 / medium, `--sandbox read-only --permission-mode plan --no-subagents --rules "$(cat docs/workers/rules.txt)"`, json, brief says "read files directly; no skill, plan tool or subagent" | FX-wave review (`docs/reviews/grok-fx-wave-2026-10-13.md`) | 22 turns, `end_turn` | **Very useful:** 4 Major (Auto-Pan constant-power half-turn, Wavetable W1 sub-block ramp from dry, effects-strip arrows on the node's own wires, Pro Gate starts open after each seek) + 1 Minor (Psy Bass subnormal tail); all four Majors confirmed by reading the code. Fixes briefed as `grok-fixes-dsp` (Sol) and `grok-fixes-ts` (Sonnet) |
| 2026-10-13 | (not run) `--sandbox strict --yolo` demo in a throwaway folder | Can `--yolo` (= `--always-approve`) make Grok an implementation worker? | — | The user asked for the test; Claude Code's auto-mode classifier refused to launch it. Left for the user to run with `!` (or allow it with a permission rule) |
| 2026-10-14 | grok-4.7 / medium (flags of the 2026-10-13 row, as far as the log records) | Trust wave and Oracle C2 foundation review (`docs/reviews/grok-trust-wave-2026-10-14.md`) | not recorded | 1 Major, 6 Minor, 1 Nit; the Major (Oracle take pattern reuse) and the Minors were fixed except two (the live stretch warning can miss a fallback shorter than the 250 ms telemetry tick; an empty stretched slice is labelled "unavailable") |
| 2026-10-14 | grok-4.7 / medium (same flags, as far as the log records) | DAW Wave 1 and Oracle web part B review (`docs/reviews/daw-wave1-review.md`) | not recorded | 4 Major, 3 Minor; fixed at the Wave 1 merge gate (`8ccae81`): one owner for the shared monitor, a discarded Oracle take on a song switch, and more |
| 2026-10-16 | grok-4.7 / medium, `--sandbox read-only --permission-mode plan --no-subagents --rules "$(cat docs/workers/rules.txt)"`, json | DAW Wave 2 review (`docs/reviews/grok-wave2-2026-10-16.md`, prompt `grok-wave2-2026-10-16-prompt.md`) | not recorded | `end_turn`; 2 Major + 4 Minor + 1 Nit, all confirmed in code, four fixed in `4017106` (a slice in a one-shot's silent tail made a second hit; insert time and duplicate at the song end did not extend the song; Bake ignored a trimmed clip and a tempo change during the bake; the conform route decoded files of any length, now 413 over 5 minutes). Deferred: sustained notes across a cut (decided 2026-10-16: they end at the cut, FL's way), the slice tool cutting an overlapping neighbour |
| 2026-10-16 | grok-4.7 / medium, `--sandbox read-only --permission-mode plan --no-subagents --rules`, json | Wave 2b review, first try | 46 turns | **Failed:** `Internal error: reqwest error stream: error sending request for url (https://cli-chat-proxy.grok.com/v1/responses)` after 46 turns, no report (a network error on Grok's side). Rerun the same command; keep the pre-written diff until the report is in |
| 2026-10-16 | grok-4.7 / medium, same flags, rerun | Wave 2b review, second try | end_turn | **Useful:** 1 Major (carried-tail ids repeat on a second slice) + 4 Minor (offline-start song, face over its editor on a tiny bench, strip-tap allocation, Make unique with a full Macros surface); all confirmed in code and fixed in `8ea1cf3` |
| 2026-10-18 | grok-4.7 / medium, read-only plan mode, `--no-subagents --rules`, json | Pre-G06 wave review | end_turn | **Useful:** 2 Major (the click ramp multiplied short clip fades; songs with a master limiter were guarded twice live, once in export) + 7 Minor; both Majors and 4 Minors confirmed and fixed, 3 Minors to Wave 3 |
| 2026-10-18 | grok-4.7 / medium, `--sandbox clone` (strict + Node read-only, clone-local) `--permission-mode dontAsk` + narrow `--allow`, json | Task G: can Grok write code without `--always-approve`? 7 runs in `../cs-grok-trial` | 1–8 turns each | **Not adopted:** edits, vitest and typecheck work; git (confirmation floor) and chained commands are cancelled; a denied call ends the run. No write escaped the clone (§5) |
| 2026-10-18 | grok-4.7 / medium, read-only plan mode, `--no-subagents --rules`, json | DAW Wave 3 review (`docs/reviews/grok-wave3-2026-10-18.md`) | 51 turns, end_turn | **Useful:** 5 Major (the playhead on the opener's frames in a detached window; Stop during the Ears debounce restarted it; split_into_repeats kept fades longer than a piece; Ctrl+S asked permission after awaits; an Oracle re-roll's redo stayed queued) + 5 Minor; all confirmed and fixed in `736e1f6` |
