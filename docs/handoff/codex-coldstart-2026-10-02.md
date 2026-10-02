# Codex cold-start test (2026-10-02)

Can a different vendor's agent (OpenAI Codex, `codex-cli 0.159.2`, logged in with ChatGPT) pick up this project from the repository alone? Method from the user: ask it questions cold; its wrong or missing answers are what the docs lack.

## Commands

```
codex exec -C /root/projects/creation-studio -s read-only --ephemeral -o docs/handoff/codex/round0.md "<cold preamble> + docs/handoff/codex/quiz.md"
codex exec … -o docs/handoff/codex/round0b.md "<cold preamble> + questions 4, 12, 13"
```

Read-only sandbox, no session saved, no file list or hints given. `git status` after each run: only the output file. The answer key was written before asking and is kept outside the repo.

## Round 0 (15 questions, fully cold)

**12 of 15 correct, each with file and line**: the architecture rule, cables and their forbidden targets, schema ownership, adding an effect end to end, why export includes macros (with the code and both tests), modulation blocks, the tempo-locked bass (`psybass.dsp` lines), the never-without-the-user rules, the heavy lock and why, rendered demos opened with `termux-open`, the Acid and Wob decisions, the Pro EQ brief and its five open questions.

**Test flaw:** questions 4, 12 and 13 (what is done, what is unverified, what is next) were answered from the answer key, which had been committed to the repo before the round. Scored as invalid.

**The gap this exposed:** the current state of the work existed nowhere in the docs. Fix: `HANDOFF.md` (phase table, next steps, the handover rule, unverified items, decisions, how to work with the user), linked from `CLAUDE.md`; the answer key moved out of the repo.

## Round 0b (questions 4, 12, 13, cold, after the fix)

**3 of 3 correct**, all from `HANDOFF.md` and the plan: the phase states; the next step (browser check, then the page's handover to engine controls with the exact rule); the unverified list; it even corrected the question by noting the handover is unimplemented, not "merged and unverified".

## Verdict

**15 of 15 from the repository alone, with a different vendor's model and no hints.** The project carries its own awareness. The one missing piece was a single "where we stand" file, now `HANDOFF.md`; keeping it current at every merge is what keeps this true.

## Still to do

- The user runs `/init` in an interactive Codex session to make its `AGENTS.md`; then the quiz is asked again (`docs/handoff/codex/quiz.md`) to confirm `AGENTS.md` points at the right files.
- On the PC: rewrite `CLAUDE.md`'s environment section (the phone rules relax).
