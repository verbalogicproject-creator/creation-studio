import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { copilotSchema, evalFixture, moduleInfo, readEvalQueries, writeEvalReport } from "@creation-studio/synth/node";
import { buildNaiveEvalPrompt } from "../../synth/src/node/surface/eval-naive.ts";
import { evalCost, registerCopilotEval, runCopilotEval, type EvalDependencies } from "../src/copilot-eval.ts";

const terminal = vi.hoisted(() => ({ question: vi.fn(), close: vi.fn() }));
vi.mock("node:readline/promises", () => ({ createInterface: () => terminal }));

function setup() {
  const query = { ...readEvalQueries()[0], request: "Write a new melody for Bass", expect: { outcome: "noop" as const } };
  const effects: EvalDependencies = {
    queries: () => [query], fixture: evalFixture,
    chat: vi.fn(async () => ({ content: JSON.stringify({ noop: { code: "out_of_scope", reason: "Notes are outside routing." } }), model: "stub", usage: { prompt_tokens: 12, completion_tokens: 4 } })),
    confirm: vi.fn(async () => true), checkBudget: vi.fn(), write: vi.fn(() => "/tmp/evals/stub.json"),
  };
  const out = vi.fn(), program = new Command().exitOverride();
  registerCopilotEval(program, out, effects);
  return { effects, out, run: (args: string[] = []) => program.parseAsync(["copilot", "eval", ...args], { from: "user" }) };
}
describe("copilot eval CLI (stubbed chat only)", () => {
  it("defaults to local and records outcome, usage, elapsed time and NOT_ESTABLISHED", async () => {
    const cli = setup(); await cli.run();
    expect(cli.effects.confirm).not.toHaveBeenCalled(); expect(cli.effects.checkBudget).not.toHaveBeenCalled();
    const report = vi.mocked(cli.effects.write).mock.calls[0][1] as any;
    expect(report).toMatchObject({ provider: "local", variant: "grounded", estimateUsd: 0, verdict: { status: "NOT_ESTABLISHED" }, components: { model: { state: "ok" } } });
    expect(report.results[0]).toMatchObject({ outcome: "noop", cites: {}, withheldReasons: null, tokens: { prompt: 12, completion: 4 }, calls: 1, failures: [] });
    expect(report.results[0].milliseconds).toBeGreaterThanOrEqual(0);
    expect(cli.out.mock.calls[0][0]).toContain("Expected\tActual");
  });
  it("prints the results before it writes the report, and a failed write reports the error without losing them", async () => {
    const cli = setup(); vi.mocked(cli.effects.write).mockImplementation(() => { throw new Error("EEXIST: file already exists"); });
    await expect(cli.run()).rejects.toThrow(/results above are printed.*EEXIST/);
    expect(cli.out).toHaveBeenCalledTimes(1); expect(cli.out.mock.calls[0]![0]).toContain("Expected\tActual");
    expect(cli.out.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(cli.effects.write).mock.invocationCallOrder[0]!);
  });
  it("rejects unknown providers before chat", async () => {
    const cli = setup(); await expect(cli.run(["--provider", "remote"])).rejects.toThrow();
    expect(cli.effects.chat).not.toHaveBeenCalled();
  });
  it("prints cost and confirms cloud before any chat", async () => {
    const cli = setup(); await cli.run(["--provider", "cloud"]);
    expect(cli.out.mock.calls[0][0]).toContain("prices table");
    expect(cli.effects.confirm).toHaveBeenCalledWith(expect.stringMatching(/Spend.*\[y\/N\]/));
    expect(vi.mocked(cli.out).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(cli.effects.confirm).mock.invocationCallOrder[0]);
    expect(vi.mocked(cli.effects.confirm).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(cli.effects.chat).mock.invocationCallOrder[0]);
    expect(cli.effects.checkBudget).toHaveBeenCalledWith(expect.any(Number));
  });
  it("--yes skips confirmation but still enforces the daily cap", async () => {
    const cli = setup(); vi.mocked(cli.effects.checkBudget).mockImplementation(() => { throw new Error("daily budget crossed"); });
    await expect(cli.run(["--provider", "cloud", "--yes"])).rejects.toThrow("daily budget crossed");
    expect(cli.effects.confirm).not.toHaveBeenCalled(); expect(cli.effects.chat).not.toHaveBeenCalled();
    expect(cli.effects.write).not.toHaveBeenCalled();
  });
  it("cloud --yes runs after budget checks", async () => {
    const cli = setup(); await cli.run(["--provider", "cloud", "--yes"]);
    expect(cli.effects.confirm).not.toHaveBeenCalled(); expect(cli.effects.chat).toHaveBeenCalled();
    expect(vi.mocked(cli.effects.checkBudget).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(cli.effects.chat).mock.invocationCallOrder[0]);
  });
  it("a declined confirmation cancels without chat or report", async () => {
    const cli = setup(); vi.mocked(cli.effects.confirm).mockResolvedValue(false);
    await cli.run(["--provider", "cloud"]);
    expect(cli.effects.chat).not.toHaveBeenCalled(); expect(cli.effects.write).not.toHaveBeenCalled();
  });
  it("rechecks the budget after confirmation", async () => {
    const cli = setup(); vi.mocked(cli.effects.checkBudget).mockImplementationOnce(() => {}).mockImplementation(() => { throw new Error("daily budget crossed"); });
    await expect(cli.run(["--provider", "cloud"])).rejects.toThrow("daily budget crossed");
    expect(cli.effects.chat).not.toHaveBeenCalled();
  });
  it("--naive sends the legacy catalogue prompt while retaining the same schema and host gates", async () => {
    const cli = setup(); await cli.run(["--naive"]);
    const input = vi.mocked(cli.effects.chat).mock.calls[0][0];
    expect(input.messages[0].content).toContain("Other available modules:");
    expect(input.messages[0].content).toContain("Modules (details for likely needs):");
    expect(input.schema).toBe(copilotSchema);
    expect(vi.mocked(cli.effects.write).mock.calls[0][1]).toMatchObject({ variant: "naive-prompt-current-host-gates" });
  });
  it("model failures degrade even when a later query succeeds", async () => {
    const cli = setup(), q = cli.effects.queries()[0];
    cli.effects.queries = () => [q, { ...q, id: "second" }];
    vi.mocked(cli.effects.chat).mockRejectedValueOnce(new Error("model off"));
    const report = await runCopilotEval({ provider: "local" }, cli.out, cli.effects);
    expect(report?.components.model).toEqual({ state: "failing", reason: "model off" });
    expect(report?.verdict.status).toBe("NOT_ESTABLISHED");
    expect(report?.results[0]).toMatchObject({ outcome: "problem", failures: [expect.stringContaining("received problem")] });
  });
  it("clarification-only runs mark the model off and never chat", async () => {
    const cli = setup(); cli.effects.queries = () => [readEvalQueries()[1]];
    const report = await runCopilotEval({ provider: "local" }, cli.out, cli.effects);
    expect(cli.effects.chat).not.toHaveBeenCalled(); expect(report?.components.model.state).toBe("off");
    expect(report?.results[0]).toMatchObject({ outcome: "clarify", tokens: { prompt: 0, completion: 0 } });
  });
  it("unknown fixture failures are reported, and later queries still run", async () => {
    const cli = setup(), q = cli.effects.queries()[0]; cli.effects.queries = () => [{ ...q, fixture: "missing" }, { ...q, id: "next" }];
    const report = await runCopilotEval({ provider: "local" }, cli.out, cli.effects);
    expect(report?.components.retrieval.state).toBe("degraded");
    expect(report?.results[0].failures.length).toBeGreaterThan(0); expect(report?.results[1].outcome).toBe("noop");
  });
  it("prices both rounds, and reports missing token usage as unknown", async () => {
    expect(evalCost(buildNaiveEvalPrompt(evalFixture("psy"), "Bass"), "Bass")).toBeGreaterThan(0);
    const cli = setup(); vi.mocked(cli.effects.chat).mockResolvedValue({ content: '{"problem":"Which Bass parameter?"}', model: "stub" });
    await cli.run();
    expect(vi.mocked(cli.effects.write).mock.calls[0][1]).toMatchObject({ results: [{ tokens: { prompt: null, completion: null } }] });
  });
  it("records real command-derived cites for a call without mutating the fixture", async () => {
    const cli = setup(), song = evalFixture("psy"), before = JSON.stringify(song);
    cli.effects.fixture = () => song;
    cli.effects.queries = () => [{ ...readEvalQueries()[0], request: "Put Pro Filter on Bass", expect: { outcome: "call", must_cite: ["op::add_insert", "module::profilter"] } }];
    vi.mocked(cli.effects.chat).mockResolvedValue({ content: JSON.stringify({ commands: [{ op: "add_insert", owner: { kind: "channel", id: "bass" }, node: { id: "new-filter", module: { id: "profilter", version: moduleInfo("profilter").version } } }], explanation: "Add Pro Filter." }), model: "stub", usage: { prompt_tokens: 12, completion_tokens: 4 } });
    const report = await runCopilotEval({ provider: "local" }, cli.out, cli.effects);
    expect(report?.results[0]).toMatchObject({ outcome: "call", failures: [], withheldReasons: null });
    expect(JSON.stringify(song)).toBe(before);
  });
  it("records withheld reasons and both rounds of token usage for an invented module", async () => {
    const cli = setup(); cli.effects.queries = () => [readEvalQueries()[3]];
    vi.mocked(cli.effects.chat).mockResolvedValue({ content: JSON.stringify({ commands: [{ op: "add_insert", owner: { kind: "channel", id: "bass" }, node: { id: "bad-filter", module: { id: "quuxatron", version: "0.1.0" } } }], explanation: "Invented filter." }), model: "stub", usage: { prompt_tokens: 12, completion_tokens: 4 } });
    const report = await runCopilotEval({ provider: "local" }, cli.out, cli.effects);
    expect(report?.results[0]).toMatchObject({ outcome: "withheld", failures: [], calls: 2, tokens: { prompt: 24, completion: 8 }, withheldReasons: { unresolved: expect.arrayContaining(["module::quuxatron"]) } });
  });
  for (const answer of ["n", "yes"]) it(`uses the readline confirmation pattern for ${answer}`, async () => {
    const inputTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY"), outputTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
    const cli = setup(), { confirm: ignored, ...effects } = cli.effects;
    terminal.question.mockResolvedValue(answer); terminal.close.mockClear();
    try {
      Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: true });
      Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: true });
      await runCopilotEval({ provider: "cloud" }, cli.out, effects);
      expect(terminal.question).toHaveBeenCalledWith(expect.stringMatching(/Spend.*\[y\/N\]/));
      expect(terminal.close).toHaveBeenCalledOnce();
      expect(cli.effects.chat).toHaveBeenCalledTimes(answer === "yes" ? 1 : 0);
    } finally {
      if (inputTTY) Object.defineProperty(process.stdin, "isTTY", inputTTY); else delete (process.stdin as { isTTY?: boolean }).isTTY;
      if (outputTTY) Object.defineProperty(process.stdout, "isTTY", outputTTY); else delete (process.stdout as { isTTY?: boolean }).isTTY;
    }
  });
  it("refuses noninteractive cloud evaluation without --yes before chat", async () => {
    const cli = setup(), { confirm: ignored, ...effects } = cli.effects;
    const inputTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    try {
      Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: false });
      await expect(runCopilotEval({ provider: "cloud" }, cli.out, effects)).rejects.toThrow("requires --yes");
      expect(cli.effects.chat).not.toHaveBeenCalled();
    } finally {
      if (inputTTY) Object.defineProperty(process.stdin, "isTTY", inputTTY); else delete (process.stdin as { isTTY?: boolean }).isTTY;
    }
  });
});

it("writes an exclusive JSON report under STUDIO_DATA/evals", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "eval-report-"));
  try {
    const file = writeEvalReport(root, "run.json", { verdict: "NOT_ESTABLISHED" });
    expect(file).toBe(path.join(root, "evals", "run.json"));
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({ verdict: "NOT_ESTABLISHED" });
    expect(() => writeEvalReport(root, "run.json", {})).toThrow();
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
