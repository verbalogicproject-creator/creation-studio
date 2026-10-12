// The family's controls for the instrument mockups: a fake bridge (one undo step per gesture, like the studio's), knobs,
// segments, latches, drawn waveform glyphs, the key strip and the ratio wheel. The real kit lives in packages/plugin-ui.
"use strict";
const PF = (() => {
  const SVG = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}, parent) => { const e = tag.includes(":") || ["svg", "path", "circle", "line", "rect", "g", "text", "polyline", "defs", "marker", "linearGradient", "stop", "clipPath"].includes(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === "text") e.textContent = v; else e.setAttribute(k, v); } if (parent) parent.appendChild(e); return e; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  // ---------- values ----------
  function format(v, p) {
    if (p.choices) return p.choices[Math.round(v)] ?? String(v);
    if (p.percent) return `${Math.round(v * 100)} %`;
    switch (p.unit) {
      case "Hz": return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2).replace(/\.?0+$/, "")} kHz` : `${Math.round(v)} Hz`;
      case "s": return v < 1 ? `${+(v * 1000).toFixed(v < 0.01 ? 1 : 0)} ms` : `${v.toFixed(2)} s`;
      case "dB": return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)} dB`;
      case "st": return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(v % 1 ? 2 : 0)} st`;
      case "cents": return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)} cents`;
      case "x": return `× ${v}`;
      case "sixteenths": return v === 0 ? "Free" : `${+v.toFixed(2)} sixteenth${v === 1 ? "" : "s"}`;
      default: return (+v.toFixed(2)).toString();
    }
  }
  function parse(text, p) {
    const t = text.trim().replace(/−/g, "-").replace(",", ".");
    const m = /^(-?[\d.]+)\s*(k|khz|hz|ms|s|%|db|st|cents)?$/i.exec(t);
    if (!m) return undefined;
    let v = Number(m[1]); const u = (m[2] || "").toLowerCase();
    if (u === "k" || u === "khz") v *= 1000; if (u === "ms") v /= 1000; if (u === "%" || p.percent) v = u === "%" || p.percent ? v / 100 : v;
    return Number.isFinite(v) ? v : undefined;
  }
  const norm = (p, v) => p.curve === "log" ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min);
  const denorm = (p, n) => { n = clamp(n, 0, 1); let v = p.curve === "log" ? p.min * (p.max / p.min) ** n : p.min + n * (p.max - p.min); if (p.step) v = Math.round(v / p.step) * p.step; return clamp(+v.toFixed(6), p.min, p.max); };

  // ---------- the fake bridge ----------
  function bridge(defs, status) {
    const P = {}, V = {}, subs = new Set(); let steps = 0;
    for (const [name, min, max, def, extra = {}] of defs) { P[name] = { name, min, max, def, ...extra }; V[name] = def; }
    const emit = (names) => { for (const f of subs) f(names); };
    const say = () => { if (status) status.textContent = steps === 1 ? "1 undo step" : `${steps} undo steps`; };
    say();
    return {
      spec: P, get: (n) => V[n],
      // A gesture: preview with move(), one undo step on end().
      begin(names) { const before = Object.fromEntries(names.map((n) => [n, V[n]])); return {
        move(n, v) { V[n] = clamp(v, P[n].min, P[n].max); emit([n]); },
        end() { if (names.some((n) => V[n] !== before[n])) { steps++; say(); } },
        cancel() { Object.assign(V, before); emit(names); },
      }; },
      set(n, v) { const g = this.begin([n]); g.move(n, v); g.end(); },
      on(f) { subs.add(f); return () => subs.delete(f); },
      p: (n) => P[n], norm: (n) => norm(P[n], V[n]), denorm: (n, x) => denorm(P[n], x), format: (n, v = V[n]) => format(v, P[n]),
    };
  }

  // ---------- knob ----------
  const ang = (n) => (-135 + 270 * n) * Math.PI / 180;
  const pt = (c, r, n) => [c + r * Math.sin(ang(n)), c - r * Math.cos(ang(n))];
  const arc = (c, r, a, b) => { if (Math.abs(b - a) < 1e-4) return ""; const [x1, y1] = pt(c, r, Math.min(a, b)), [x2, y2] = pt(c, r, Math.max(a, b)); return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${Math.abs(b - a) > 2 / 3 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`; };
  function knob(host, b, name, { size = "S", label, mod } = {}) {
    const p = b.p(name), px = size === "L" ? 56 : 40, c = px / 2, r = c - 5;
    const box = el("div", { class: `k is-${size}` }, host);
    const lg = el("span", { class: "pf-legend", text: label ?? p.label ?? name }, box); el("i", { class: `pf-port${mod ? " is-cabled" : ""}`, "aria-hidden": "true" }, lg);
    const svg = el("svg", { width: px, height: px, viewBox: `0 0 ${px} ${px}`, role: "slider", tabindex: "0", "aria-label": label ?? p.label ?? name }, box);
    for (let i = 0; i <= 10; i++) { const [x1, y1] = pt(c, r + 1, i / 10), [x2, y2] = pt(c, r + 3.5, i / 10); el("line", { class: "tick", x1, y1, x2, y2 }, svg); }
    el("path", { class: "track", d: arc(c, r - 1, 0, 1) }, svg);
    const modArc = mod ? el("path", { class: "mod", d: "" }, svg) : undefined;
    const valArc = el("path", { class: "arc" }, svg);
    el("circle", { class: "cap", cx: c, cy: c, r: r - 5 }, svg);
    const idx = el("line", { class: "idx" }, svg);
    const live = mod ? el("circle", { class: "live", r: 2.6 }, svg) : undefined;
    const entry = el("input", { type: "text", "aria-label": `${label ?? name} value`, spellcheck: "false" }, box);
    const lv = mod ? el("span", { class: "livev" }, box) : undefined;
    const bip = p.min < 0 && p.max > 0, zero = bip ? norm(p, 0) : 0;
    const draw = () => {
      const n = b.norm(name);
      valArc.setAttribute("d", arc(c, r - 1, Math.min(zero, n), Math.max(zero, n)));
      const [a1, a2] = pt(c, r - 13, n), [b1, b2] = pt(c, r - 6, n);
      idx.setAttribute("x1", a1); idx.setAttribute("y1", a2); idx.setAttribute("x2", b1); idx.setAttribute("y2", b2);
      if (document.activeElement !== entry) entry.value = b.format(name);
      svg.setAttribute("aria-valuetext", b.format(name));
      if (mod) { const lo = clamp(n - mod.depth, 0, 1), hi = clamp(n + mod.depth, 0, 1); modArc.setAttribute("d", arc(c, r + 4.5, lo, hi)); const ln = clamp(n + mod.depth * Math.sin(mod.t), 0, 1); const [x, y] = pt(c, r + 4.5, ln); live.setAttribute("cx", x); live.setAttribute("cy", y); lv.textContent = `Live ${b.format(name, b.denorm(name, ln))}`; }
    };
    b.on((ns) => { if (ns.includes(name)) draw(); }); draw();
    if (mod) { const tick = () => { mod.t += 0.05; draw(); requestAnimationFrame(tick); }; if (!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(tick); }
    let g, y0, n0;
    svg.addEventListener("pointerdown", (e) => { svg.setPointerCapture(e.pointerId); g = b.begin([name]); y0 = e.clientY; n0 = b.norm(name); box.classList.add("is-active"); });
    svg.addEventListener("pointermove", (e) => { if (!g) return; g.move(name, b.denorm(name, n0 + (y0 - e.clientY) / (e.shiftKey ? 1500 : 150))); });
    const up = () => { if (!g) return; g.end(); g = undefined; box.classList.remove("is-active"); };
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", () => { g?.cancel(); g = undefined; box.classList.remove("is-active"); });
    svg.addEventListener("dblclick", () => b.set(name, p.def));
    svg.addEventListener("wheel", (e) => { e.preventDefault(); b.set(name, b.denorm(name, b.norm(name) + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.005 : 0.03))); }, { passive: false });
    svg.addEventListener("keydown", (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); b.set(name, b.denorm(name, b.norm(name) + d * (e.shiftKey ? 0.005 : 0.03))); });
    entry.addEventListener("keydown", (e) => { if (e.key === "Enter") { const v = parse(entry.value, p); if (v === undefined) { entry.classList.add("is-bad"); return; } entry.classList.remove("is-bad"); b.set(name, clamp(v, p.min, p.max)); entry.blur(); } if (e.key === "Escape") { entry.value = b.format(name); entry.classList.remove("is-bad"); entry.blur(); } });
    entry.addEventListener("blur", () => { entry.value = b.format(name); });
    return box;
  }

  // ---------- drawn waveforms ----------
  // Paths in a 26×14 box. `morph` blends a saw into a pulse of width pw (Psy Bass's Wave and Pulse width).
  function wavePath(kind, w = 26, h = 14, pw = 0.5, morph = 0) {
    const m = 2, H = h - 2 * m, top = m, bot = h - m, mid = h / 2;
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64, ph = (t * 2) % 1; let y;
      switch (kind) {
        case "sine": y = Math.sin(2 * Math.PI * t * 2); break;
        case "half": y = Math.max(0, Math.sin(2 * Math.PI * t * 2)) * 2 - 1; break;
        case "abs": y = Math.abs(Math.sin(2 * Math.PI * t * 2)) * 2 - 1; break;
        case "pulse": case "square": y = ph < (kind === "pulse" ? pw : 0.5) ? 1 : -1; break;
        case "triangle": y = ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph; break;
        case "saw": y = 1 - 2 * ph; break;
        case "morph": y = (1 - morph) * (1 - 2 * ph) + morph * (ph < pw ? 1 : -1); break;
        default: y = 0;
      }
      pts.push(`${(m + t * (w - 2 * m)).toFixed(2)},${(mid - y * H / 2).toFixed(2)}`);
    }
    return `M${pts.join(" L")}`;
  }
  const glyph = (kind, opts = {}) => { const s = el("svg", { viewBox: "0 0 26 14", "aria-hidden": "true" }); el("path", { d: wavePath(kind, 26, 14, opts.pw, opts.morph) }, s); return s; };

  // ---------- segments, latch ----------
  function seg(host, b, name, options, { glyphs, label, disabled, compact } = {}) {
    const wrap = el("div", { class: "pf-col" }, host);
    const lg = el("span", { class: "pf-legend", text: label ?? b.p(name).label ?? name }, wrap); el("i", { class: "pf-port" }, lg);
    const g = el("div", { class: `seg${disabled ? " is-disabled" : ""}${compact ? " is-compact" : ""}`, role: "radiogroup", "aria-label": label ?? name }, wrap);
    const buttons = options.map((o, i) => { const bt = el("button", { type: "button", role: "radio", "aria-label": o, title: o }, g); if (glyphs?.[i]) bt.appendChild(glyph(glyphs[i])); if (!compact || !glyphs) el("span", { text: o }, bt); bt.addEventListener("click", () => b.set(name, i)); return bt; });
    const draw = () => buttons.forEach((bt, i) => { const on = Math.round(b.get(name)) === i; bt.setAttribute("aria-checked", on); bt.tabIndex = on ? 0 : -1; });
    b.on((ns) => { if (ns.includes(name)) draw(); }); draw();
    g.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const i = clamp(Math.round(b.get(name)) + d, 0, options.length - 1); b.set(name, i); buttons[i].focus(); });
    return wrap;
  }
  function latch(host, b, name, label) {
    const bt = el("button", { type: "button", class: "latch", role: "switch" }, host); el("i", {}, bt); el("span", { text: label }, bt);
    const draw = () => bt.setAttribute("aria-checked", b.get(name) >= 0.5);
    bt.addEventListener("click", () => b.set(name, b.get(name) >= 0.5 ? 0 : 1)); b.on((ns) => { if (ns.includes(name)) draw(); }); draw();
    return bt;
  }

  // ---------- the key strip ----------
  const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
  function keys(host, { from = 28, octaves = 2, onDown, onUp }) {
    const strip = el("div", { class: "keys", role: "group", "aria-label": "Audition keys" }, host);
    const whites = [], blacks = [];
    for (let n = from; n < from + octaves * 12 + 1; n++) (NAMES[n % 12].includes("♯") ? blacks : whites).push(n);
    const wEls = new Map();
    whites.forEach((n) => { const k = el("div", { class: "w", "data-note": n, "aria-label": noteName(n) }, strip); if (n % 12 === 0 || n === from) el("span", { text: noteName(n) }, k); wEls.set(n, k); });
    requestAnimationFrame(() => blacks.forEach((n) => { const left = wEls.get(n - 1); if (!left) return; const k = el("div", { class: "b", "data-note": n, "aria-label": noteName(n) }, strip); k.style.left = `${left.offsetLeft + left.offsetWidth - strip.clientWidth * 0.0105}px`; }));
    let held;
    strip.addEventListener("pointerdown", (e) => { const n = Number(e.target.closest("[data-note]")?.dataset.note); if (!n) return; strip.setPointerCapture(e.pointerId); held = n; e.target.closest("[data-note]").classList.add("is-down"); onDown?.(n); });
    const up = () => { if (held === undefined) return; strip.querySelector(`[data-note="${held}"]`)?.classList.remove("is-down"); onUp?.(held); held = undefined; };
    strip.addEventListener("pointerup", up); strip.addEventListener("pointercancel", up);
    return strip;
  }

  // ---------- the ratio wheel ----------
  // FM ratios are 0 (read as 1/2) to 16. The drum shows the neighbours either side; drag, wheel or arrow keys turn it.
  const RATIO = (v) => (v === 0 ? "½" : String(v));
  function ratio(host, b, name, label) {
    const box = el("div", { class: "ratio" }, host);
    const lg = el("span", { class: "pf-legend", text: label }, box); el("i", { class: "pf-port" }, lg);
    const drum = el("div", { class: "drum", tabindex: "0", role: "slider", "aria-label": label }, box);
    const strip = el("div", { class: "strip" }, drum); el("div", { class: "win" }, drum);
    const cells = Array.from({ length: 17 }, (_, i) => el("span", { text: RATIO(i) }, strip));
    const draw = () => { const v = Math.round(b.get(name)); strip.style.transform = `translateX(${42 - v * 28}px)`; cells.forEach((c, i) => c.classList.toggle("is-on", i === v)); drum.setAttribute("aria-valuetext", `ratio ${RATIO(v)}`); };
    b.on((ns) => { if (ns.includes(name)) draw(); }); draw();
    let g, x0, v0;
    drum.addEventListener("pointerdown", (e) => { drum.setPointerCapture(e.pointerId); g = b.begin([name]); x0 = e.clientX; v0 = b.get(name); });
    drum.addEventListener("pointermove", (e) => { if (g) g.move(name, clamp(Math.round(v0 - (e.clientX - x0) / 28), 0, 16)); });
    drum.addEventListener("pointerup", () => { g?.end(); g = undefined; });
    drum.addEventListener("wheel", (e) => { e.preventDefault(); b.set(name, clamp(Math.round(b.get(name)) + (e.deltaY > 0 ? 1 : -1), 0, 16)); }, { passive: false });
    drum.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault(); b.set(name, clamp(Math.round(b.get(name)) + d, 0, 16)); });
    return box;
  }

  // ---------- a draggable handle on an svg ----------
  function handle(svg, { r = 7, label, onStart, onMove, onEnd, onDouble }) {
    const g = el("g", { tabindex: "0", role: "slider", "aria-label": label }, svg);
    el("circle", { class: "g-hit", r: r + 9 }, g); const dot = el("circle", { class: "g-handle", r }, g);
    let at;
    const toLocal = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
    g.addEventListener("pointerdown", (e) => { e.stopPropagation(); g.setPointerCapture(e.pointerId); at = toLocal(e); dot.classList.add("is-hot"); onStart?.(); });
    g.addEventListener("pointermove", (e) => { if (!at) return; const p = toLocal(e); onMove?.(p, e.shiftKey ? 0.1 : 1); });
    const end = () => { if (!at) return; at = undefined; dot.classList.remove("is-hot"); onEnd?.(); };
    g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
    g.addEventListener("dblclick", () => onDouble?.());
    return { place(x, y) { for (const c of g.children) { c.setAttribute("cx", x); c.setAttribute("cy", y); } }, node: g };
  }

  // ---------- audition: a small voice through WebAudio, so the key strip makes a sound in the mockup ----------
  let ctx;
  function voice(build) {
    return { on(note) { ctx ??= new AudioContext(); const v = build(ctx, 440 * 2 ** ((note - 69) / 12)); this.cur?.stop(); this.cur = v; }, off() { this.cur?.release(); } };
  }

  function scaleButtons(host, face) {
    const s = el("span", { class: "scale", role: "group", "aria-label": "Face size" }, host);
    for (const z of [1, 1.25, 1.5, 2]) { const bt = el("button", { type: "button", "aria-pressed": z === 1, text: `${z * 100} %` }, s); bt.addEventListener("click", () => { face.style.zoom = z; s.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === bt)); }); }
  }

  return { el, clamp, bridge, knob, seg, latch, keys, ratio, handle, glyph, wavePath, voice, noteName, scaleButtons, format, norm, denorm };
})();

/* Tabs for a face's deck. Keyboard: arrows move, Home and End jump (the WAI-ARIA tabs pattern). The chosen tab is kept
   per face in this browser. `marks()` refreshes each tab's patina dot (a cabled control inside) and its route count. */
PF.tabs = (root, { counts = {} } = {}) => {
  const tabs = [...root.querySelectorAll('[role="tab"]')], key = `pf-tab:${root.closest("[data-plugin]")?.dataset.plugin ?? "face"}`;
  const panel = (t) => root.querySelector(`[role="tabpanel"][data-panel="${t.dataset.tab}"]`);
  const pick = (t, focus = false) => {
    for (const x of tabs) { const on = x === t; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; panel(x).hidden = !on; }
    if (focus) t.focus();
    try { localStorage.setItem(key, t.dataset.tab); } catch { /* the choice still holds for this page */ }
  };
  root.addEventListener("click", (e) => { const t = e.target.closest('[role="tab"]'); if (t) pick(t); });
  root.addEventListener("keydown", (e) => {
    const i = tabs.indexOf(e.target); if (i < 0) return;
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (j === undefined) return; e.preventDefault(); pick(tabs[(j + tabs.length) % tabs.length], true);
  });
  let saved; try { saved = localStorage.getItem(key); } catch { saved = null; }
  pick(tabs.find((t) => t.dataset.tab === saved) ?? tabs[0]);
  const marks = () => {
    for (const t of tabs) {
      const live = panel(t).querySelector(".pf-port.is-cabled") !== null;
      let dot = t.querySelector(".live"); if (live && !dot) { dot = document.createElement("i"); dot.className = "live"; dot.setAttribute("aria-hidden", "true"); t.append(dot); } else if (!live && dot) dot.remove();
      const n = counts[t.dataset.tab]?.(); let c = t.querySelector(".count");
      if (n) { if (!c) { c = document.createElement("span"); c.className = "count"; t.append(c); } c.textContent = String(n); c.setAttribute("aria-label", `${n} on`); } else c?.remove();
    }
  };
  marks();
  return { marks, pick: (id) => pick(tabs.find((t) => t.dataset.tab === id)) };
};
