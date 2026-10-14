import { createHash } from "node:crypto";
import { EngineCore, type Program } from "../src/engine/core.ts";
import { wavetableData } from "../src/engine/wavetable.ts";

export const warmCases = [
  { osc1_warp: 9, osc1_warp_amt: .7, osc2_warp: 14, osc2_warp_amt: -.4 },
  { osc1_warp: 7, osc1_warp_amt: -.9, osc2_warp: 12, osc2_warp_amt: .3 },
  { osc1_warp: 15, osc1_warp_amt: .5, osc2_warp: 16, osc2_warp_amt: -.8 },
];
export function warmHash(params: Record<string, number>, chunk = 128) {
  const p: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data: wavetableData() }], params: { i: { ...params, amp_sustain: 1, osc2_level: .3 } } };
  const core = new EngineCore(p, 48000), out = [new Float32Array(4096), new Float32Array(4096)];
  core.push([{ frame: 0, key: "i", midi: [0x90, 64, 100] }, { frame: 1001, key: "i", param: "osc1_warp", value: params.osc2_warp! }, { frame: 2503, key: "i", param: "osc1_warp", value: params.osc1_warp! }]);
  for (let at = 0; at < 4096; at += chunk) core.render(at, Math.min(chunk, 4096 - at), out, at);
  const h = createHash("sha256");
  for (const channel of out) h.update(Buffer.from(channel.buffer));
  return h.digest("hex");
}
