# Worker sandboxes: one local clone per task (2026-10-11)

**Why clones and not worktrees.** A worktree keeps its git data in the main repo (`<main>/.git/worktrees/<name>`), outside the worker's folder. That broke three workers on 2026-10-11:
- Codex's `workspace-write` sandbox exposes that data read-only, so `git commit` fails (`index.lock`) even with `--add-dir <main>/.git`.
- Grok's `strict` sandbox (Landlock) cannot read files in the main checkout, such as a `--prompt-file` brief.
- A worker that cannot commit loses everything if it crashes.

A local clone has its own `.git` inside the worker's folder: the brief is inside its sandbox, the main repo stays untouchable, and Grok and agy can commit. **Codex cannot commit even in a clone** (verified 2026-10-11, designer `sol`): its `workspace-write` sandbox keeps any `.git` read-only. Tell Codex workers to leave their work uncommitted and list the commits they would make; the coordinator commits after reading the diff (`git -C ../cs-$T add -A && git -C ../cs-$T commit`).

## Set up (coordinator, before launch)

Commit the brief to `master` first, so the clone contains it.

```bash
cd ~/Desktop/codex/my_project/creation-studio
T=<task>; B=<codex|grok|agy>/$T            # e.g. T=p1-journal B=codex/p1-journal
git clone -q . ../cs-$T && git -C ../cs-$T switch -q -c $B
(cd ../cs-$T && npm ci --no-audit --no-fund)  # before launch: worker sandboxes block network
cp -a ~/creation-studio-data/. ../cs-$T/data/ # only if the task runs a server (STUDIO_DATA=data, STUDIO_PORT=519x)
```

`git clone` of a local path hard-links the object files: it is fast and costs almost no disk. The clone's `origin` is the local main repo; workers never push (rules.txt), and their sandboxes cannot write there anyway.

## Launch

Point the tool at the clone, with the brief path inside the clone:
- codex: `-C ../cs-$T < ../cs-$T/docs/workers/briefs/$T.md`. No `--add-dir` is needed.
- grok: `--cwd ../cs-$T -p "$(cat ../cs-$T/docs/workers/briefs/$T.md)"`.
- agy: `cd ../cs-$T && agy -p "$(cat docs/workers/briefs/$T.md)" …`.

## Bring the work back (coordinator)

```bash
git -C ../cs-$T status --porcelain            # empty? if not, the worker left work uncommitted: commit it there
git fetch ../cs-$T $B:$B                      # the branch now exists in the main repo
git log --oneline master..$B && git diff master...$B --stat
git merge --no-ff $B                          # after review and gates
```

## Clean up (after the merge)

```bash
git -C ../cs-$T status --porcelain && git branch --contains $(git -C ../cs-$T rev-parse HEAD)   # nothing unfetched
rm -rf ../cs-$T && git branch -d $B
```

Then free the machine (the PC has 15 GB RAM, a 7.8 GB zram swap and a 16 GB swapfile behind it since 2026-10-13 as a safety net, not room to run models from, and `/tmp` is RAM-backed):

```bash
pgrep -af "cs-$T/" && pkill -f "[c]s-$T/"     # the worker's leftover test or build processes
find /tmp -maxdepth 1 -user $(id -u) -mmin +120 \( -name 'studio-test*' -o -name '*-test-*' -o -name 'render-*' -o -name 'fresh-project*' \) -exec rm -rf {} +   # old test data folders
```

## Also

- **Browsers:** workers do not open Chrome or Playwright; their sandboxes block it (Codex's crashed with `sandbox_host_linux.cc … Operation not permitted`). Chrome checks are the coordinator's, after the merge.
- Worktrees made before 2026-10-11 (`cs-sol`, `cs-grok`) are finished as they are; the coordinator commits for them.

## Clone status (2026-10-12, night)

All 67 clones were merged into `master` (65 by their own commits; `cs-cpu` as `8efdc3c`, `cs-rv0` folded in as `654a7a9`), had no uncommitted tracked changes, and were **removed on the user's word**. This freed about 26 GB. Their renders and reports, which were never in git (`auditions/`, `sound-auditions*/`, `artifacts/`, `tools/overs/`, 4 GB from 18 clones), were moved first to `~/Desktop/codex/my_project/clone-archive-2026-10-12/<clone>/`. New clones follow the recipe above.
