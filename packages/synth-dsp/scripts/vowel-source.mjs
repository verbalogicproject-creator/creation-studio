// Generate only the table/morph extension; the original Vowel core stays intact.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { VOWEL_TABLES, VOWEL_LETTERS } from "../src/vowel-tables.mjs";
export function tables() {
  const rows = VOWEL_LETTERS.map(v => VOWEL_TABLES.bass[v]);
  const pick = (name, values) => `vxl_${name}(v) = (${values.join(",")}):ba.selectn(5,min(4,max(0,int(v))));`;
  return `// Generated formant tables/morph (scripts/vowel-source.mjs).
// Numeric bass rows from the Csound manual, Formant Values (see vowel-tables.mjs).
// Frequencies, bandwidths and relative levels all morph; coefficient glides
// happen AFTER control-rate tan/pow, avoiding per-sample JavaScript imports.
${[1,2,3].flatMap((f, i) => [pick(`f${f}`, rows.map(r => r[`f${f}`])), pick(`bw${f}`, rows.map(r => r.bw[i])), pick(`db${f}`, rows.map(r => r.level[i]))]).join("\n")}
vxl_sq(x) = x * min(1e30,max(-1e30,x));
vxl_bound(x) = min(8,max(-8,x));
// The equivalent TPT a1/a2/a3 form: compute the division at block rate,
// then glide coefficients, keeping audio math in WASM and states bounded.
vxl_morphBp(a1,a2,a3) = (core ~ (_, _)) : (!,!,_) with {
  core(s1,s2,x) = vxl_bound(2*b-s1),vxl_bound(2*lp-s2),b with {
    v = x-s2; b = a1*s1+a2*v; lp = s2+a2*s1+a3*v;
  };
};
vxl_lerp(a,b,m) = a+(b-a)*m;
vxl_formant(f,bw,db,shift,res,x) = (x:vxl_morphBp(vxl_glide(0.01,a1),vxl_glide(0.01,a2),vxl_glide(0.01,a3)))*gain with {
  hz = min(0.45*ma.SR,max(20,f*shift));
  Q = min(80,max(0.7,f/bw*(0.5+1.5*res)));
  g = tan(ma.PI*hz/ma.SR);
  r = 0.5/Q;
  a1 = 1/(1+g*(g+2*r)); a2 = g*a1; a3 = g*a2;
  gain = vxl_glide(0.01,ba.db2linear(db)/sqrt(3*Q));
};
vxl_morph(a,b,m,shift,res,x) = sum(i,3,vxl_formant(
  vxl_lerp((vxl_f1(a),vxl_f2(a),vxl_f3(a)):ba.selectn(3,i),(vxl_f1(b),vxl_f2(b),vxl_f3(b)):ba.selectn(3,i),m),
  vxl_lerp((vxl_bw1(a),vxl_bw2(a),vxl_bw3(a)):ba.selectn(3,i),(vxl_bw1(b),vxl_bw2(b),vxl_bw3(b)):ba.selectn(3,i),m),
  vxl_lerp((vxl_db1(a),vxl_db2(a),vxl_db3(a)):ba.selectn(3,i),(vxl_db1(b),vxl_db2(b),vxl_db3(b)):ba.selectn(3,i),m),shift,res,x));
`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL("../dsp/vowel.lib", import.meta.url);
  const original = fs.readFileSync(file,"utf8").split("// Generated formant tables/morph")[0];
  fs.writeFileSync(file, original + tables());
}
