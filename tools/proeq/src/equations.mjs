export const maxSlope = id => id === 1 || id === 8 ? 5 : 1;
// Filter equations shared by the generated Faust source and the generated JS response model.
// Matched designs adapted from Signalsmith Audio's MIT-licensed filters.h. See THIRD_PARTY.md.
// Expressions intentionally use the same operations in both generated languages.
export const equations = {
  common: [
    ["f", "min(22000, min(0.49 * sr, max(10, frequency)))"],
    ["q", "max(0.1, quality)"],
    ["A", "pow(10, gain / 40)"],
    ["G", "sq(A)"],
    ["w", "2 * PI * f / sr"],
    ["g0", "tan(w / 2)"],
    ["r0", "0.5 / q"],
    ["fm", "max(0.04 * sr, f)"],
    ["wm", "2 * PI * fm / sr"],
    ["blend", "min(1, max(0, (f / sr - 0.04) / 0.04))"],
  ],
  matched: [
    ["damp", "select2(kind == 0, r0, r0 / A)"],
    ["v", "sqrt(abs(1 - sq(damp))) * wm"],
    // Avoid exp(-x) * cosh(x) overflow at large damping.
    ["p", "exp(-damp * wm)"],
    ["a1", "select2(damp > 1, -2 * p * cos(v), 0 - exp(-damp * wm + v) - exp(-damp * wm - v))"],
    ["a2", "sq(p)"],
    ["D0", "sq(1 + a1 + a2)"],
    ["D1", "sq(1 - a1 + a2)"],
    ["D2", "-4 * a2"],
    ["p1", "sq(sin(wm / 2))"],
    ["p0", "1 - p1"],
    ["p2", "4 * p0 * p1"],
    ["den", "D0 * p0 + D1 * p1 + D2 * p2"],
  ],
  bell: [
    ["R1", "den * sq(G)"],
    ["R2", "(-D0 + D1 + 4 * (p0 - p1) * D2) * sq(G)"],
    ["B2", "(R1 - R2 * p1 - D0) / (4 * sq(p1))"],
    ["B1", "R2 + D0 + 4 * (p1 - p0) * B2"],
    ["W", "0.5 * (sqrt(D0) + sqrt(max(0, B1)))"],
    ["b0", "0.5 * (W + sqrt(max(0, sq(W) + B2)))"],
    ["b1", "0.5 * (sqrt(D0) - sqrt(max(0, B1)))"],
    ["b2", "-B2 / max(0.00000001, 4 * b0)"],
  ],
  lowpass: [
    ["B1", "(den * sq(q) - D0 * p0) / p1"],
    ["b0", "0.5 * (sqrt(D0) + sqrt(max(0, B1)))"],
    ["b1", "sqrt(D0) - b0"],
    ["b2", "0"],
  ],
  highpass: [
    ["b0", "sqrt(max(0, den)) * q / (4 * p1)"],
    ["b1", "-2 * b0"],
    ["b2", "b0"],
  ],
  convert: [
    ["dm", "max(0.00000001, 1 - a1 + a2)"],
    ["dp", "max(0.00000001, 1 + a1 + a2)"],
    ["gm", "sqrt(dp / dm)"],
    ["rm", "(1 - a2) / sqrt(dp * dm)"],
    ["lm", "(b0 + b1 + b2) / dp"],
    ["hm", "(b0 - b1 + b2) / dm"],
    ["bm", "2 * (b0 - b2) / sqrt(dp * dm)"],
  ],
  shelf: [
    ["ratio", "sqrt(sq(r0) + 1) - r0"],
    ["ct", "tan(w * ratio / 2) / g0"],
    ["rs", "max(0.001, 0.5 / ct - 0.5 * ct)"],
  ],
};

export function designDefinition(type) {
  let defs = [...equations.common];
  let outputs;
  if ([0, 3, 4].includes(type)) {
    defs.push(["kind", String(type)], ...equations.matched,
      ...equations[type === 0 ? "bell" : type === 3 ? "lowpass" : "highpass"], ...equations.convert);
    const r = type === 0 ? "r0 / A" : "r0";
    const lp = type === 4 ? "0" : "1", hp = type === 3 ? "0" : "1";
    const bp = type === 0 ? "2 * r0 * A" : "0";
    outputs = [`g0 + blend * (gm - g0)`, `${r} + blend * (rm - ${r})`,
      `${lp} + blend * (lm - ${lp})`, `${bp} + blend * (bm - ${bp})`, `${hp} + blend * (hm - ${hp})`];
  } else if (type === 1 || type === 2) {
    defs.push(...equations.shelf);
    outputs = [type === 1 ? "g0 / sqrt(A)" : "g0 * sqrt(A)", "rs", type === 1 ? "G" : "1", "2 * rs * A", type === 1 ? "1" : "G"];
  } else {
    // A precisely centred notch; bandwidth compensation protects its lower boundary.
    defs.push(...equations.shelf);
    outputs = ["g0", "rs", "1", "0", "1"];
  }
  return { defs, outputs };
}

export function javascriptDesign() {
  const head = `const { sin, cos, tan, exp, sqrt, abs, min, max, pow } = Math;\nconst PI = Math.PI, sq = x => x * x, select2 = (c, a, b) => c ? b : a;\n`;
  return head + Array.from({ length: 6 }, (_, type) => {
    const { defs, outputs } = designDefinition(type);
    return `export function design${type}(frequency, quality, gain, sr) {\n${defs.map(([n, e]) => `  const ${n} = ${e};`).join("\n")}\n  return [${outputs.join(", ")}];\n}\n`;
  }).join("\n") + `export const designs = [design0, design1, design2, design3, design4, design5];\n`;
}

export function faustDesign() {
  return Array.from({ length: 6 }, (_, type) => {
    const { defs, outputs } = designDefinition(type);
    return `design${type}(frequency, quality, gain) = (${outputs.join(", ")}) with {\n  sr = ma.SR;\n${defs.map(([n, e]) => `  ${n} = ${e.replaceAll("PI", "ma.PI")};`).join("\n")}\n};`;
  }).join("\n");
}

// Same expressions, typed for the DAW page. No second filter equation implementation.
export function typescriptDesign() {
  return "// Generated from tools/proeq/src/equations.mjs; do not edit.\n" + javascriptDesign()
    .replace("sq = x =>", "sq = (x: number) =>")
    .replace("select2 = (c, a, b) =>", "select2 = (c: boolean, a: number, b: number) =>")
    .replaceAll("const kind =", "const kind: number =")
    .replaceAll("(frequency, quality, gain, sr) {", "(frequency: number, quality: number, gain: number, sr: number): number[] {");
}
