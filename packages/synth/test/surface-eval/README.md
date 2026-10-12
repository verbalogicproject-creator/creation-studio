# Copilot evaluation queries

Add your own objects to `queries.json`, each with a unique `id`, your unchanged request, `fixture: "psy"`, `author: "user"`, `independent: true`, and `expect.outcome` (`call`, `clarify`, `noop`, `withheld`, or `problem`). Write independent requests before inspecting retrieval or model replies; use `independent: false` for revisions prompted by a reply. Add graph ids to `expect.must_retrieve` for facts that must be retrieved and packed, `expect.forbidden` for identities that must never appear, and `expect.must_cite` for command-derived citations. Optional `context` supplies `focusedWindow` and `openWindows` SAG ids. To use another song, commit a sanitized schema-version-2 song as `fixtures/<name>.json` and set `fixture` to that name. The five coordinator examples are scaffolding and cannot qualify the result.

Run `npx vitest run packages/synth/test/surface-eval.test.ts` for retrieval, evidence and packing checks without a model. This checks evidence and clarification only; other outcome expectations and citations are checked by the live harness.

Only on the user's word, with the local model started and workers stopped:

```sh
npm run studio -- copilot eval
npm run studio -- copilot eval --naive
```

`--provider cloud` prints a conservative estimate covering a repair for every eligible query and confirms spending before calling chat. `--yes` skips the interactive question, never the daily budget checks. Cloud calls retain the core provider's per-call ledger reservations. No proposals are applied; fixtures are copied in memory, and reports are created exclusively under `STUDIO_DATA/evals/`.

`--naive` restores the pre-SG2 word-matched prompt from `5cdd245`: likely-module details and the list of every available module. It replaces the system prompt sent through the injected chat seam; the current evidence, citation and validation gates remain active in both variants. Thus this is a prompt A/B, not a replay of the old ungated Copilot. Retrieval and packed ids in both reports describe the current host gates. A clarified request never reaches chat even with `--naive`. Reports label this explicitly as `naive-prompt-current-host-gates`.

Each report contains the original queries, outcomes, checks, command cites, withheld reasons, provider token usage (null when unavailable), total elapsed time including repairs, component states and the qualification verdict. Elapsed time is observed; prompt estimates are not measured tokenizer counts. `ESTABLISHED` requires at least 20 distinct independent user-written queries, passing expectations, and no degraded component. An unobserved, off or failing model prevents qualification. Live quality and A/B results remain unverified until the user runs them.
