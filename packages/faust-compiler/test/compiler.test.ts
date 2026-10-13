import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { afterAll, describe, expect, it } from "vitest";
import { CompilerRequest, CompilerReply } from "../src/protocol.ts";
import { CanvasCompilerClient } from "../../synth/src/node/canvas-compile.ts";
import { instance } from "../src/facts.ts";

const client = new CanvasCompilerClient(), root = fs.mkdtempSync(path.join(os.tmpdir(), "cc-helper-test-"));
const request = (id: string, code = 'gain=hslider("gain",1,0,2,0.01); process=*(gain),*(gain);') => CompilerRequest.parse({ kind: "compile", id, name: "HelperTest", code, outputDir: path.join(root, id), allow: {}, options: ["-ftz", "2"] });
afterAll(() => client.close());

describe("separate Faust process", () => {
  it("keeps one compiler warm, serializes concurrent requests and exposes real UI facts", async () => {
    const version = await client.version();
    expect(version).not.toBe("");
    const [a, b] = await Promise.all([client.request(request("a")), client.request(request("b"))]);
    expect(a.kind).toBe("compiled"); expect(b.kind).toBe("compiled");
    expect(client.starts).toBe(1);
    if (a.kind !== "compiled") throw new Error("No compiled reply");
    expect(CompilerReply.parse(a).kind).toBe("compiled");
    expect([a.inputs, a.outputs, a.firstSound]).toEqual([2, 2, 0]);
    const parameter = a.params.find((p) => p.name === "gain")!;
    expect(parameter).toMatchObject({ min: 0, max: 2, default: 1 });
    const module = new WebAssembly.Module(fs.readFileSync(a.wasm));
    const dsp = instance(module, a.meta); dsp.set(parameter.index, 0.5);
    dsp.input(0)[0] = 1; dsp.compute();
    expect(dsp.output(0)[0]).toBe(0.5);
  });
  it("rejects unapproved math, invalid Faust and non-flushing options; the next request still works", async () => {
    await expect(client.request(request("math", "process=pow(_,1.5),_;"))).rejects.toThrow(/unapproved JavaScript math/);
    expect(fs.existsSync(path.join(root, "math", "program.wasm"))).toBe(false);
    await expect(client.request(request("syntax", "process = missing_symbol;"))).rejects.toThrow(/missing_symbol/);
    await expect(client.request({ ...request("ftz"), options: ["-ftz", "1"] })).rejects.toThrow(/-ftz 2/);
    expect(await client.version()).not.toBe("");
    expect(client.starts).toBe(1);
  });
  it("the protocol rejects unknown operations and malformed file/option shapes", () => {
    expect(CompilerRequest.safeParse({ kind: "get-code", id: "c" }).success).toBe(false);
    expect(CompilerRequest.safeParse({ ...request("c"), options: ["-ftz 2"] }).success).toBe(false);
    expect(CompilerReply.safeParse({ kind: "compiled", id: "c", wasm: "x" }).success).toBe(false);
  });
});
