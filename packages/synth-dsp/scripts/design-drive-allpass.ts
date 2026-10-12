// Original numerical allpass halfband design: fit the two arms' phase
// difference to omega on the passband. No filter code or coefficient tables.
import { writeFileSync } from "node:fs";

function solve(a: number[][], b: number[]) {
  const n = b.length, m = a.map((row, i) => [...row, b[i]!]);
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(m[i]![k]!) > Math.abs(m[p]![k]!)) p = i;
    [m[k], m[p]] = [m[p]!, m[k]!];
    const d = m[k]![k]!;
    for (let j = k; j <= n; j++) m[k]![j]! /= d;
    for (let i = 0; i < n; i++) if (i !== k) {
      const v = m[i]![k]!;
      for (let j = k; j <= n; j++) m[i]![j]! -= v * m[k]![j]!;
    }
  }
  return m.map((row) => row[n]!);
}
export function designAllpass(sections = 6, edge = 23000 / 96000 * 2 * Math.PI) {
  const n = 2 * sections, points = 512;
  const frequencies = Array.from({ length: points }, (_, i) => edge * (i + 1) / points);
  let q = Array.from({ length: n }, (_, i) => -0.02 - 8 * (i / (n - 1)) ** 1.3);
  const weights = new Array<number>(points).fill(1);
  const residuals = (v: number[]) => frequencies.map((w) => w + v.reduce((s, t, j) => s + (j % 2 ? 2 : -2) * Math.atan(Math.exp(t) * Math.tan(w)), 0));
  const cost = (v: number[]) => residuals(v).reduce((s, r, i) => s + weights[i]! * r * r, 0);
  let lambda = 1e-3;
  for (let outer = 0; outer < 8; outer++) {
    for (let iter = 0; iter < 150; iter++) {
      const residual = residuals(q), a = Array.from({ length: n }, () => new Array<number>(n).fill(0)), b = new Array<number>(n).fill(0);
      frequencies.forEach((w, i) => {
        const jac = q.map((v, j) => { const t = Math.exp(v) * Math.tan(w); return (j % 2 ? 2 : -2) * t / (1 + t * t); });
        for (let j = 0; j < n; j++) {
          b[j]! -= weights[i]! * jac[j]! * residual[i]!;
          for (let k = 0; k < n; k++) a[j]![k]! += weights[i]! * jac[j]! * jac[k]!;
        }
      });
      for (let j = 0; j < n; j++) a[j]![j]! += lambda;
      const change = solve(a, b), next = q.map((v, j) => Math.max(-20, Math.min(5, v + change[j]!)));
      if (cost(next) < cost(q)) { q = next; lambda = Math.max(1e-16, lambda / 3); }
      else lambda = Math.min(1e3, lambda * 10);
    }
    const r = residuals(q), worst = Math.max(...r.map(Math.abs));
    r.forEach((v, i) => { weights[i] = Math.max(0.01, Math.abs(v) / worst) ** 0.5; });
  }
  const residual = residuals(q), error = Math.max(...residual.map(Math.abs));
  const coefficients = q.map((v) => (1 - Math.exp(v)) / (1 + Math.exp(v)));
  return { sections, edge, coefficients, maxPhaseError: error, stopDb: 20 * Math.log10(Math.sin(error / 2)) };
}
if (process.argv[1]?.endsWith("design-drive-allpass.ts")) {
  const designs = [4, 5, 6, 7, 8].map((sections) => designAllpass(sections));
  writeFileSync("auditions/drive/allpass-design.json", JSON.stringify(designs, null, 2) + "\n");
  console.log(JSON.stringify(designs, null, 2));
}
