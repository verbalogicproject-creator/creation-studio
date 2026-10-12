// Original windowed-sinc halfbands and homomorphic minimum-phase comparison.
// Generates explicit polyphase lanes: Faust still runs at the host sample rate.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

export type Phase = "linear" | "minimum";

export function allpassHelpers() {
  return [1, 2, 4].map((size) => {
    const xs = Array.from({ length: size }, (_, i) => `x${i}`), ys = xs.map((_, i) => `y${i}`);
    const lines = xs.flatMap((x, i) => [`${ys[i]} = a * ${x} + ${i ? `s${i - 1}` : "s"};`, `s${i} = ${x} - a * ${ys[i]};`]);
    return `drv_ap${size}(a) = (core ~ _) : (!, ${ys.map(() => "_").join(", ")}) with {\n  core(s, ${xs.join(", ")}) = s${size - 1}, ${ys.join(", ")} with { ${lines.join(" ")} };\n};\n`;
  }).join("\n");
}
export function allpassSource(factor: number, coefficients: number[], aa: 0 | 1 | 2, name: string, linear = false) {
  const lines: string[] = [];
  const arm = (xs: string[], branch: number, label: string) => {
    let current = xs;
    for (let i = branch; i < coefficients.length; i += 2) {
      const next = xs.map((_, p) => `${label}_${i}_${p}`);
      const tuple = `${label}_${i}`;
      lines.push(`${tuple} = (${current.join(", ")}) : drv_ap${xs.length}(${coefficients[i]!.toPrecision(17)});`);
      next.forEach((v, p) => lines.push(`${v} = ${tuple} : (${xs.map((_, j) => j === p ? "_" : "!").join(", ")});`));
      current = next;
    }
    return current;
  };
  let lanes = ["x"];
  for (let size = 2; size <= factor; size *= 2) {
    const a = arm(lanes, 0, `u${size}a`), b = arm(lanes, 1, `u${size}b`);
    lanes = a.flatMap((v, i) => [v, b[i]!]);
  }
  const shaped = lanes.map((v, p) => {
    const a = v, b = delay(lanes[(p - 1 + factor) % factor]!, p < 1 ? 1 : 0), c = delay(lanes[(p - 2 + factor) % factor]!, p < 2 ? 1 : 0);
    const body = linear ? aa === 0 ? a : aa === 1 ? `0.5 * (${a} + ${b})` : `(${a} + ${b} + ${c}) / 3`
      : aa === 0 ? `f(${a})` : aa === 1 ? `drv_adaa(f, F, ${a}, ${b})` : `${name === "drv_os8" || name === "drv_foldos4" ? "drv_foldaa2" : "drv_adaa2"}(${name === "drv_os8" || name === "drv_foldos4" ? "" : "f, F, G, "}${a}, ${b}, ${c})`;
    lines.push(`s${p} = ${body};`);
    return `s${p}`;
  });
  const aligned = aa === 1 ? shaped.map((v, p) => { lines.push(`a${p} = 0.5 * (${v} + ${delay(shaped[(p - 1 + factor) % factor]!, p === 0 ? 1 : 0)});`); return `a${p}`; }) : shaped;
  const pad = aa ? factor - 1 : 0;
  lanes = aligned.map((_, p) => delay(aligned[(p - pad + factor) % factor]!, p < pad ? 1 : 0));
  for (let size = factor / 2; size >= 1; size /= 2) {
    const even = Array.from({ length: size }, (_, p) => lanes[2 * p]!);
    const odd = Array.from({ length: size }, (_, p) => delay(lanes[(2 * p - 1 + 2 * size) % (2 * size)]!, p === 0 ? 1 : 0));
    const a = arm(even, 0, `d${size}a`), b = arm(odd, 1, `d${size}b`);
    lanes = a.map((v, p) => { const id = `d${size}_${p}`; lines.push(`${id} = 0.5 * (${v} + ${b[p]});`); return id; });
  }
  return `${name}(${linear ? "x" : "f, F, G, x"}) = ${lanes[0]} with {\n  ${lines.join("\n  ")}\n};\n`;
}
function i0(x: number) {
  let sum = 1, term = 1;
  for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) ** 2; sum += term; }
  return sum;
}
function dft(real: number[], imag: number[], inverse = false) {
  const n = real.length, re = new Array<number>(n), im = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    let r = 0, v = 0;
    for (let j = 0; j < n; j++) {
      const a = (inverse ? 2 : -2) * Math.PI * k * j / n, c = Math.cos(a), s = Math.sin(a);
      r += real[j]! * c - imag[j]! * s; v += real[j]! * s + imag[j]! * c;
    }
    re[k] = r / (inverse ? n : 1); im[k] = v / (inverse ? n : 1);
  }
  return { re, im };
}
export function halfband(taps = 65, phase: Phase = "linear") {
  const mid = (taps - 1) / 2, beta = 10;
  let h = Array.from({ length: taps }, (_, k) => {
    const t = k - mid;
    return t === 0 ? 0.5 : t % 2 === 0 ? 0 : Math.sin(Math.PI * t / 2) / (Math.PI * t) * i0(beta * Math.sqrt(1 - (t / mid) ** 2)) / i0(beta);
  });
  // Preserve the exact halfband zeros and midpoint; normalize just the odd arm.
  const oddSum = h.reduce((a, b, k) => a + (k % 2 ? b : 0), 0);
  h = h.map((v, k) => k % 2 ? v * 0.5 / oddSum : v);
  if (phase === "minimum") {
    const n = 1024, z = new Array<number>(n).fill(0), padded = [...h, ...new Array<number>(n - taps).fill(0)];
    const spectrum = dft(padded, z);
    const cep = dft(spectrum.re.map((v, k) => Math.log(Math.max(1e-9, Math.hypot(v, spectrum.im[k]!)))), z, true);
    const causal = cep.re.map((v, k) => k === 0 || k === n / 2 ? v : k < n / 2 ? 2 * v : 0);
    const log = dft(causal, z);
    const impulse = dft(log.re.map((v, k) => Math.exp(v) * Math.cos(log.im[k]!)), log.re.map((v, k) => Math.exp(v) * Math.sin(log.im[k]!)), true);
    h = impulse.re.slice(0, taps);
    const sum = h.reduce((a, b) => a + b, 0);
    h = h.map((v) => v / sum);
  }
  return h;
}

const delay = (v: string, n: number) => n ? `${v}@${n}` : v;
function fir(h: number[], lanes: string[], p: number, up: boolean) {
  const size = lanes.length;
  const terms = new Map<string, number>();
  h.forEach((c, k) => {
    if (Math.abs(c) < 1e-12 || (up && (p - k) % 2 !== 0)) return;
    const at = up ? (p - k) / 2 : 2 * p - k;
    const lane = ((at % size) + size) % size, wait = -Math.floor(at / size);
    const v = delay(lanes[lane]!, wait);
    terms.set(v, (terms.get(v) ?? 0) + c * (up ? 2 : 1));
  });
  const groups = new Map<string, string[]>();
  for (const [v, c] of terms) {
    const key = c.toPrecision(17);
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  return [...groups].map(([c, vs]) => `(${c}) * (${vs.join(" + ")})`).join(" + ");
}

export function oversamplerSource(factor: number, phase: Phase, taps: number, aa: 0 | 1 | 2 = 1, name = "drv_os", linear = false) {
  const h = halfband(taps, phase), inner = halfband(33, phase), lines: string[] = [];
  let lanes = ["x"];
  for (let size = 2; size <= factor; size *= 2) {
    const next = Array.from({ length: size }, (_, p) => `u${size}_${p}`);
    next.forEach((v, p) => lines.push(`${v} = ${fir(size === 2 ? h : inner, lanes, p, true)};`));
    lanes = next;
  }
  const shapes = lanes.map((_, p) => `s${p}`);
  shapes.forEach((v, p) => {
    const prev = (back: number) => delay(lanes[(p - back + factor) % factor]!, p < back ? 1 : 0);
    const a = lanes[p]!, b = prev(1), c = prev(2);
    const body = linear ? aa === 0 ? a : aa === 1 ? `0.5 * (${a} + ${b})` : `(${a} + ${b} + ${c}) / 3`
      : aa === 0 ? `f(${a})` : aa === 1 ? `drv_adaa(f, F, ${a}, ${b})` : `${name === "drv_foldos4" ? "drv_foldaa2" : "drv_adaa2"}(${name === "drv_foldos4" ? "" : "f, F, G, "}${a}, ${b}, ${c})`;
    lines.push(`${v} = ${body};`);
  });
  // Second-order ADAA has one high-rate sample of linear group delay. Add
  // factor-1 samples before decimation so its total delay is an integer frame.
  const aligned = aa === 1 ? shapes.map((v, p) => {
    const a = `a${p}`;
    lines.push(`${a} = 0.5 * (${v} + ${delay(shapes[(p - 1 + factor) % factor]!, p === 0 ? 1 : 0)});`);
    return a;
  }) : shapes;
  const pad = aa ? factor - 1 : 0;
  lanes = aligned.map((_, p) => delay(aligned[(p - pad + factor) % factor]!, p < pad ? 1 : 0));
  for (let size = factor / 2; size >= 1; size /= 2) {
    const next = Array.from({ length: size }, (_, p) => `d${size}_${p}`);
    next.forEach((v, p) => lines.push(`${v} = ${fir(size === 1 ? h : inner, lanes, p, false)};`));
    lanes = next;
  }
  return `${name}(${linear ? "x" : "f, F, G, x"}) = ${lanes[0]} with {\n  ${lines.join("\n  ")}\n};\n`;
}

export function candidateSource(root: string, factor: number, phase: Phase, taps: number, aa: 0 | 1 | 2) {
  const lib = readFileSync(join(root, "packages/synth-dsp/dsp/drive.lib"), "utf8");
  // Keep the comparison's shared WIP signal path fixed as the shipped DSP
  // evolves. This is a read-only snapshot, not a reset of the working tree.
  const dsp = execFileSync("git", ["show", "378e2481:packages/synth-dsp/dsp/drive.dsp"], { cwd: root, encoding: "utf8" });
  const latency = (taps - 1) / 2 + 32 * (0.5 - 1 / factor) + (aa ? 1 : 0);
  return dsp.replace('import("drive.lib");', lib + "\n" + oversamplerSource(factor, phase, taps, aa))
    .replace("primitive(v) =", "second(v) = (w0 + w2) * drv_softG(v) + w1 * drv_tubeG(v) + w3 * drv_hardG(v) + w4 * drv_foldG(v);\nprimitive(v) =")
    .replace("soft = drv_aa(drv_soft, drv_softF, z);", "soft = drv_os(drv_soft, drv_softF, drv_softG, z);")
    .replace("combined = drv_aa(shape, primitive, z);", "combined = drv_os(shape, primitive, second, z);")
    .replace("0.5 * (band + band')", "drv_os(drv_identity, drv_identityF, drv_identityG, band)")
    .replace("0.5 * (x + x')", "drv_os(drv_identity, drv_identityF, drv_identityG, x)")
    .replace("wet - x", `wet - x@${latency}`).replace("drv_normal(x + mix", `drv_normal(x@${latency} + mix`).replace(", x)\nwith", `, x@${latency})\nwith`)
    .replace("bit * w5", `bit@${latency} * w5`);
}
