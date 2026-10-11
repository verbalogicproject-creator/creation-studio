# Prompting headless Antigravity CLI (`agy`): a reusable worker workflow

*Checked 2026-10-11 against the installed `agy 1.3.3` (`agy --help`, `agy models` after sign-in) and guides ([continuumcode](https://continuumcode.ai/guides/antigravity-cli/), [computingforgeeks install](https://computingforgeeks.com/install-antigravity-cli-linux-macos-windows/), [codeagentswarm](https://www.codeagentswarm.com/en/guides/how-to-use-antigravity-cli)). Signed in by the user on 2026-10-11.*

Antigravity CLI is Google's terminal agent (the successor of Gemini CLI). Installed at `~/.local/bin/agy` by `curl -fsSL https://antigravity.google/cli/install.sh | bash` (the installer verifies a checksum). Settings: `~/.gemini/antigravity-cli/` (`settings.json`); MCP: `~/.gemini/config/mcp_config.json` or `.agents/mcp_config.json`; workspace context files: `GEMINI.md` and **`AGENTS.md`** (ours is read automatically).

## 1. Models (from `agy models`, signed in, 2026-10-11)

| Slug | Name | Use it here for |
|---|---|---|
| `gemini-3.8-flash-high` / `-medium` / `-low` | Gemini 3.8 Flash | Fast implementation (`high`), docs and mechanical edits (`medium`/`low`) |
| `gemini-3.7-flash-*`, `gemini-3.6-flash-*` | Older Flash (high/medium/low) | Fallback |
| `gemini-3.1-pro-high` / `-low` | Gemini 3.1 Pro (no medium) | Reviews, plans, hard bugs (`high`) |
| `claude-opus-5-5-high` / `-medium` / `-low` | Claude Opus 5.5 | A strong second opinion from another harness (same model family as the coordinator) |
| `claude-sonnet-5-5-high` / `-medium` / `-low` | Claude Sonnet 5.5 | Implementation worker, like our Sonnet subagents |
| `gpt-oss-120b-medium` | GPT-OSS 120B | Cheap checks |

Pass the full slug to `--model`; the effort is part of the slug. `--effort` also exists; when both are given, check which wins on the first run (the slug is the safe choice).

**Effort.** The installed help says `--effort low|medium|high|xhigh|max` (one guide lists only low/medium/high; the installed CLI wins). "Low effort on mechanical edits is dramatically faster; high effort on a genuinely hard bug is a different tool."

## 2. The flags that matter (from the installed `--help`)

| Flag | Meaning |
|---|---|
| `-p, --print` (alias `--prompt`) | One prompt, non-interactive, then exit |
| `--output-format text \| json \| stream-json` | Print-mode output. JSON carries a `status`: `SUCCESS`, `ERROR`, `CANCELED`, `INTERRUPTED`, `INVALID`, `WAITING`, `RUNNING` |
| `--json-schema <schema or file>` | Constrain the final answer |
| `--input-format stream-json` | One NDJSON message per stdin line, a turn each (needs `--output-format stream-json`) |
| `--model <slug>` / `--effort <level>` | Model and effort |
| `--mode accept-edits \| plan` | Edits applied without asking, or plan only (read-only) |
| `--sandbox` | Terminal restrictions on |
| `--add-dir <dir>` | Add a directory to the workspace (repeatable) |
| `--print-timeout <dur>` | Print-mode limit; installed help says default `0s` = wait until done (a guide says 5m; set it explicitly) |
| `--dangerously-skip-permissions` | Approve every tool call: never on this PC outside a throwaway container |
| `-c, --continue` / `--conversation <ID>` | Continue the last or a given conversation |
| `--project`, `--new-project` | Antigravity project scoping |
| `--disable-slash-commands` | No slash or skill expansion in print mode (use it for briefs that contain `/`) |

**Permissions in print mode.** Tools that need approval are **soft-denied with a note on stderr**, and the run can end `WAITING`. Grant narrow permissions in `~/.gemini/antigravity-cli/settings.json`:
```json
{ "permissions": { "allow": ["command(npm)", "command(npx)", "command(git)", "write_file(apps/)", "write_file(packages/)", "write_file(docs/)"] } }
```
(syntax verified 2026-10-11: `command(<program>)` entries load, the log shows them at start). The workspace also has to be in `trustedWorkspaces`. A command outside the list is soft-denied **and ends the run** with `status: SUCCESS` and stderr "no output produced — a tool required the \"command\" permission"; the agy log (`~/.gemini/antigravity-cli/log/cli-*.log`) says only `soft-denying tool confirmation "RunCommand"`, not which command. Resume with `agy -c -p "continue …"`, naming the allowed commands in the prompt. Editing `settings.json` needs the user's OK. Check the JSON `status`, not only the exit code.

## 3. Recipes

`agy` works on the current directory, so `cd` into the target first. Assume `export PATH=~/.local/bin:$PATH`; launch long runs in the background.

**A. Read-only review or report.**
```bash
cd ~/Desktop/codex/my_project/creation-studio
agy -p "$(cat docs/reviews/<name>-prompt.md)" --mode plan --sandbox \
  --model gemini-3.1-pro-high --print-timeout 0 --disable-slash-commands \
  --output-format text > docs/reviews/<name>.md 2> /tmp/claude-1000/<name>.log
```

**B. Implementation in a local clone** (set up as in `clones.md`).
```bash
cd ../cs-<task>
agy -p "$(cat docs/workers/briefs/<task>.md)" --mode accept-edits --sandbox \
  --model gemini-3.8-flash-high --print-timeout 0 --disable-slash-commands \
  --output-format json > /tmp/claude-1000/<task>.json 2> /tmp/claude-1000/<task>.log
python3 -c "import json;print(json.load(open('/tmp/claude-1000/<task>.json')).get('status'))"
```
If the run ends `WAITING`, a permission was soft-denied: read the stderr note, add the narrow allow rule, and continue with `agy -c -p "continue"`.

**C. Structured triage.** `agy -p "<question>" --mode plan --json-schema docs/workers/schemas/findings.json --output-format json`.

**D. Follow-up.** `agy -c -p "<follow-up>"` (same directory) or `--conversation <ID>`.

## 4. Prompt template

Use the skeleton in `prompting-headless-codex.md` §4 (task line, "infer scope and act without asking", read-first list, task with plan item id, the rules list, gates, report format), and:

- `AGENTS.md` is loaded automatically; still restate the non-negotiable rules in the brief.
- **Order for Gemini** (Google's guide, `docs/prompting/gemini.md`, "Gemini 3" section): role, the critical rules and the report format at the very top; the read-first files and other long context in the middle; the specific task last, opening with "Based on the files above, …". Use one structure style (Markdown headings) throughout, and include one example report block.
- State the date ("Today is 2026-10-11") and ground it: "claim only what you read; say 'not found' otherwise".
- Say that a denied command must not be retried: try one other approach, then stop and report (a soft-denied command ends the run anyway, §2).
- Do not ask it to show a plan first; for a hard bug add "think very hard before editing".
- Ask for the commit trailer `Co-Authored-By: Antigravity (<model>) <noreply@google.com>`.
- Pass long briefs through `"$(cat file)"`; with `--disable-slash-commands`, a leading `/` in the brief is not treated as a command.

## 5. Gotchas

- `--sandbox` restricts the terminal; whether it also lets `git commit` write to the main repo's `.git/worktrees/` is **unverified**: if commits fail, commit for the worker.
- Do not delete `~/.gemini/` wholesale: it holds the new CLI's settings and MCP config too.
- Over SSH the CLI prints an authorization URL and waits for a code.
- `brew install --cask antigravity` is the desktop app, not the CLI (irrelevant on Linux, but guides mix them up).
- The desktop Antigravity app and the CLI can conflict over settings; keep only the CLI on this PC unless the user wants the IDE.

## 6. Run log

| Date | Model / effort | Task | Duration | Verdict |
|---|---|---|---|---|
| 2026-10-11 | gemini-3.8-flash-medium, `--mode plan --sandbox`, json | Smoke test: quote two CLAUDE.md rules | 12 s | Correct; JSON keys `status` (`SUCCESS`) and `response`; no files touched |
| 2026-10-11 | gemini-3.8-flash-high, accept-edits, sandbox | P0.7 docs + P0.8 | 8.5 min to the first stop | 7 good doc commits, then stopped on a non-allowed command; resumed with `-c` |
