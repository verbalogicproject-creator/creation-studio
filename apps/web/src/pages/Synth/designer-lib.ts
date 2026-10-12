// The prompt designer's pure half, from the prompt package, imported by relative path (as server routes do elsewhere: in a worktree the package name
// would resolve to the main checkout). designer.ts and render.ts have no Gemini client and no node APIs, so the web bundle takes only them.
export * from "@creation-studio/prompt/designer";
export { lint, renderPrompt, type Lint, type MusicSpec } from "@creation-studio/prompt/render";
