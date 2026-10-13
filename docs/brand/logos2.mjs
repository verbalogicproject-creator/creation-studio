// Fractal Creation Studio: SVG logo round 2 (2026-10-13): the triangle approach (round 1's d2) in different styles.
// node logos2.mjs <outDir>
import fs from "node:fs";
import path from "node:path";

const out = path.resolve(process.argv[2] ?? "out2");
fs.mkdirSync(out, { recursive: true });
const PHI = (1 + Math.sqrt(5)) / 2, TAU = Math.PI * 2;
const f = (n) => +n.toFixed(2);
const C = { cyan: "#2ef2ff", violet: "#8a3dff", magenta: "#ff3fd2", green: "#a6ff2e", white: "#f4f1ff", gold: "#ffcf4a" };
const lerpHex = (a, b, t) => "#" + [0, 2, 4].map((i) => Math.round(parseInt(a.slice(1 + i, 3 + i), 16) * (1 - t) + parseInt(b.slice(1 + i, 3 + i), 16) * t).toString(16).padStart(2, "0")).join("");
const ramp = (stops, t) => { const s = Math.min(stops.length - 1.0001, Math.max(0, t) * (stops.length - 1)), i = Math.floor(s); return lerpHex(stops[i], stops[i + 1], s - i); };
const glow = (id, sd) => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${sd}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const svg = (body, defs = "", bg = "#000") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-512 -512 1024 1024" width="1024" height="1024"><defs>${defs}</defs><rect x="-512" y="-512" width="1024" height="1024" fill="${bg}"/>${body}</svg>`;
const save = (name, s) => fs.writeFileSync(path.join(out, `${name}.svg`), s);
/** The corners of an upward triangle of circumradius R, turned by `turn` radians, centred a little low so it sits optically centred. */
const tri = (R, turn = 0, cy = 40) => [0, 1, 2].map((i) => { const th = -Math.PI / 2 + (TAU * i) / 3 + turn; return [R * Math.cos(th), cy + R * Math.sin(th)]; });
const poly = (pts) => pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");
function waveform(width, amp, cycles, cy = 40) {
  const pts = [];
  for (let i = 0; i <= 300; i++) { const t = i / 300, w = Math.sin(Math.PI * t) ** 2; pts.push([(t - 0.5) * width, cy - amp * w * Math.sin(TAU * cycles * t)]); }
  return poly(pts);
}

// 1. Neon vortex: eight nested triangles, each 1/phi^0.5 of the last and turned a little more, from cyan through violet to magenta.
function vortex() {
  let body = "";
  for (let k = 0; k < 8; k++) body += `<polygon points="${poly(tri(440 / PHI ** (k / 2), (k * 9 * Math.PI) / 180))}" fill="none" stroke="${ramp([C.cyan, C.violet, C.magenta], k / 7)}" stroke-width="${f(16 - k * 1.4)}" stroke-linejoin="round"/>`;
  body += `<polyline points="${waveform(300, 46, 1.5)}" fill="none" stroke="${C.white}" stroke-width="12" stroke-linecap="round"/>`;
  return svg(`<g filter="url(#g)">${body}</g>`, glow("g", 6));
}

// 2. Sierpinski: the triangle subdivided into its own fractal (depth 5), a waveform crossing the empty centre.
function sierpinski() {
  let body = "";
  const draw = (a, b, c, d) => {
    if (d === 0) { body += `<polygon points="${poly([a, b, c])}" fill="${ramp([C.cyan, C.violet], (a[1] + 400) / 900)}"/>`; return; }
    const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    draw(a, m(a, b), m(a, c), d - 1); draw(m(a, b), b, m(b, c), d - 1); draw(m(a, c), m(b, c), c, d - 1);
  };
  const [a, b, c] = tri(450);
  draw(a, b, c, 5);
  body += `<polyline points="${waveform(330, 40, 1.5, 120)}" fill="none" stroke="${C.green}" stroke-width="14" stroke-linecap="round"/>`;
  return svg(body);
}

// 3. Prism facets: nested turning triangles filled with alternating tones, like a cut gem catching light.
function prism() {
  let body = "";
  for (let k = 0; k < 6; k++) {
    const pts = tri(440 / PHI ** (k / 1.4), (k * 14 * Math.PI) / 180);
    body += `<polygon points="${poly(pts)}" fill="${ramp(k % 2 ? [C.violet, "#3b1a7a"] : [C.cyan, "#0d6b78"], k / 5)}" stroke="#000" stroke-width="6" stroke-linejoin="round"/>`;
  }
  body += `<polyline points="${waveform(220, 34, 1.5)}" fill="none" stroke="${C.white}" stroke-width="12" stroke-linecap="round"/>`;
  return svg(body);
}

// 4. Monoline: one thin white line weight, three triangles and the waveform; quiet and premium.
function monoline() {
  let body = "";
  for (let k = 0; k < 3; k++) body += `<polygon points="${poly(tri(420 / PHI ** k, (k * 20 * Math.PI) / 180))}" fill="none" stroke="${C.white}" stroke-width="7" stroke-linejoin="round"/>`;
  body += `<polyline points="${waveform(300, 44, 1.5)}" fill="none" stroke="${C.white}" stroke-width="7" stroke-linecap="round"/>`;
  return svg(body);
}

// 5. The eye in the triangle: a psychedelic all-seeing eye whose pupil is a waveform ring, rays fanning out.
function eyeTriangle() {
  let body = "";
  for (let k = 0; k < 2; k++) body += `<polygon points="${poly(tri(440 - k * 60, (k * 6 * Math.PI) / 180))}" fill="none" stroke="${k ? C.violet : C.cyan}" stroke-width="${14 - k * 5}" stroke-linejoin="round"/>`;
  const lid = (s) => `M ${-150 * s} 100 Q 0 ${100 - 110 * s} ${150 * s} 100 Q 0 ${100 + 110 * s} ${-150 * s} 100 Z`;
  body += `<path d="${lid(1)}" fill="none" stroke="${C.magenta}" stroke-width="10"/>`;
  const ring = [];
  for (let i = 0; i <= 360; i++) { const th = (i / 360) * TAU, r = 52 + 7 * Math.sin(8 * th); ring.push([r * Math.cos(th), 100 + r * Math.sin(th)]); }
  body += `<polygon points="${poly(ring)}" fill="none" stroke="${C.green}" stroke-width="7"/><circle cy="100" r="20" fill="${C.white}"/>`;
  for (let i = 0; i < 9; i++) { const th = -Math.PI / 2 + ((i - 4) * Math.PI) / 18; body += `<line x1="${f(200 * Math.cos(th))}" y1="${f(100 + 200 * Math.sin(th))}" x2="${f(270 * Math.cos(th))}" y2="${f(100 + 270 * Math.sin(th))}" stroke="${C.cyan}" stroke-width="5" opacity="0.7"/>`; }
  return svg(`<g filter="url(#g)">${body}</g>`, glow("g", 4));
}

// 6. Patch triangle: the edges are patch cables that sag a little, the corners are jacks, a waveform in the middle.
function patchTriangle() {
  let body = "";
  const [a, b, c] = tri(400);
  const cable = (p, q, col) => { const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, dx = -(my - 40) * 0.12, dy = (mx) * 0.12; return `<path d="M ${f(p[0])} ${f(p[1])} Q ${f(mx + dx)} ${f(my + dy)} ${f(q[0])} ${f(q[1])}" fill="none" stroke="${col}" stroke-width="22" stroke-linecap="round"/>`; };
  body += cable(a, b, C.cyan) + cable(b, c, C.violet) + cable(c, a, C.magenta);
  for (const [x, y] of [a, b, c]) body += `<circle cx="${f(x)}" cy="${f(y)}" r="44" fill="#000" stroke="${C.white}" stroke-width="12"/><circle cx="${f(x)}" cy="${f(y)}" r="14" fill="${C.white}"/>`;
  body += `<polyline points="${waveform(260, 40, 1.5, 80)}" fill="none" stroke="${C.green}" stroke-width="14" stroke-linecap="round"/>`;
  return svg(`<g filter="url(#g)">${body}</g>`, glow("g", 3));
}

// 7. Solid favicon: a filled triangle with the inner triangles and the waveform cut out (negative space); 16 px safe.
function solidMark() {
  const outer = tri(450), mid = tri(450 / PHI, (16 * Math.PI) / 180), inner = tri(450 / PHI ** 2, (32 * Math.PI) / 180);
  const defs = `<linearGradient id="lg" x1="0" y1="-1" x2="0" y2="1"><stop offset="0" stop-color="${C.cyan}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient><mask id="m"><rect x="-512" y="-512" width="1024" height="1024" fill="#fff"/><polygon points="${poly(mid)}" fill="none" stroke="#000" stroke-width="34" stroke-linejoin="round"/><polygon points="${poly(inner)}" fill="#000"/><polyline points="${waveform(330, 50, 1.5)}" fill="none" stroke="#000" stroke-width="30" stroke-linecap="round"/></mask>`;
  return svg(`<polygon points="${poly(outer)}" fill="url(#lg)" mask="url(#m)" stroke="url(#lg)" stroke-width="30" stroke-linejoin="round"/>`, defs);
}

// 8. The same solid mark on white (the light version).
const solidLight = () => solidMark().replace('fill="#000"/>', 'fill="#fff"/>').replace(/<rect x="-512" y="-512" width="1024" height="1024" fill="#000"\/>/, '<rect x="-512" y="-512" width="1024" height="1024" fill="#fff"/>');

// 9. Wordmark: the neon vortex beside the name, for headers.
function wordmark() {
  const mark = vortex().replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "").replace(/<rect[^>]*\/>/, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-512 -512 1024 1024" width="1024" height="1024"><rect x="-512" y="-512" width="1024" height="1024" fill="#000"/><g transform="translate(0,-110) scale(0.62)">${mark}</g><text y="330" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="70" letter-spacing="10" fill="${C.white}">FRACTAL</text><text y="400" text-anchor="middle" font-family="DejaVu Sans" font-weight="300" font-size="34" letter-spacing="16" fill="${C.cyan}">CREATION STUDIO</text></svg>`;
}

save("t1-neon-vortex", vortex());
save("t2-sierpinski", sierpinski());
save("t3-prism-facets", prism());
save("t4-monoline", monoline());
save("t5-eye-in-triangle", eyeTriangle());
save("t6-patch-cable-triangle", patchTriangle());
save("t7-solid-favicon-dark", solidMark());
save("t8-solid-favicon-light", solidLight());
save("t9-wordmark", wordmark());
console.log(fs.readdirSync(out).join("\n"));
