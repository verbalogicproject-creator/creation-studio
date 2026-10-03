import { maxSlope } from "./equations.mjs";
import { History, defaults, TYPES, SLOPES, MODES, addBand, clamp, freqAt, xAt, gainAt, yAt, pinchQ, validateState } from "./model.mjs";
import { response, bandResponse } from "./response.mjs";
import { AudioHost } from "./audio.mjs";

const $ = id => document.getElementById(id);
const colours = ["#c9e99b", "#f0bb7d", "#80c8cb", "#c1a4e0", "#dd9fb5", "#88b9ec", "#e2d784", "#8bd4a2"];
let selected = null, spec = null, frozen = false, domain = 0, resolution = 4096, listening = false, matchPending = false;
let abSlot = 0, abStates = [defaults(), defaults()], presets = [], gesture = null, wheelTimer = null;
const notice = text => { $("notice").textContent = text; };
const safe = fn => async (...args) => { try { return await fn(...args); } catch (e) { notice(e.message); } };
const host = new AudioHost({ notice, cancelled: () => { if (matchPending) cancelMatch(); }, spectrum: data => { spec = data; drawGraph(); }, meters: values => {
  values.forEach((v, i) => {
    const name = i ? "output" : "input", db = 20 * Math.log10(Math.max(1e-9, v));
    $(`${name}-meter`).style.width = `${clamp((db + 60) / 60 * 100, 0, 100)}%`;
    $(`${name}-db`).textContent = db < -90 ? "−∞ dBFS" : `${db.toFixed(1)} dBFS`;
  });
  $("clip").classList.toggle("active", values[1] >= 1);
}, matched: delta => {
  matchPending = false; $("match").textContent = "Match level"; $("match").disabled = false;
  if (delta === null) { notice("Not enough audible signal to match levels."); return; }
  history.edit(s => { s.output = clamp(s.output + delta, -24, 24); }); notice(`Output adjusted ${delta.toFixed(1)} dB from the five-second comparison.`);
}, loaded: name => {
  $("file-name").textContent = name; $("play").disabled = false; $("export-wav").disabled = !host.buffer;
  $("loop-start").value = "0"; $("loop-end").value = host.duration.toFixed(2);
  $("player-mode").textContent = host.buffer ? "Decoded · precise looping · local audio" : "Streaming · approximate loops · no full waveform";
  audioReady(); drawWave();
}, ended: () => { $("play").textContent = "▶ Play"; cancelMatch(); } });
const history = new History(defaults(), state => {
  if (matchPending) cancelMatch();
  host.update(state); abStates[abSlot] = structuredClone(state);
  if (listening) host.listen(band());
  renderControls(); drawGraph();
});
const band = () => history.state.bands.find(b => b.id === selected && b.used);
const sr = () => host.context?.sampleRate ?? 48000;
function audioReady() {
  $("engine-status").textContent = "Audio ready"; $("engine-status").classList.add("active");
  $("audio-start").textContent = "Audio enabled"; $("sample-rate").textContent = `${sr() / 1000} kHz`;
  configureAnalysis();
}
function cancelMatch() { matchPending = false; host.node?.port.postMessage({ cancelMatch: true }); $("match").textContent = "Match level"; $("match").disabled = false; }
function configureAnalysis() { host.config(domain, resolution, frozen, document.visibilityState === "visible"); }
let listenRequest = 0;
function stopListen() { ++listenRequest; listening = false; host.listen(null); $("listen").setAttribute("aria-pressed", "false"); }
function download(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type })), a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function renderControls() {
  const b = band(), state = history.state;
  for (const option of $("slope").options) { option.hidden = Number(option.value) > maxSlope(b?.id); option.disabled = option.hidden; }
  $("band-count").textContent = `${state.bands.filter(b => b.used).length} / 8 bands`;
  $("graph-empty").style.display = state.bands.some(b => b.used) ? "none" : "flex";
  $("undo").disabled = !history.undoStack.length; $("redo").disabled = !history.redoStack.length;
  $("bypass").setAttribute("aria-pressed", String(state.bypass));
  if (document.activeElement !== $("output")) $("output").value = state.output.toFixed(1);
  $("band-tabs").replaceChildren(...state.bands.filter(b => b.used).map(b => {
    const button = document.createElement("button"); button.className = "band-tab"; button.style.setProperty("--band-color", colours[b.id - 1]);
    button.textContent = b.id; button.setAttribute("aria-label", `Select band ${b.id}, ${MODES[b.stereo]}, ${b.on ? "on" : "off"}`);
    button.setAttribute("aria-pressed", String(b.id === selected)); button.addEventListener("click", () => select(b.id)); return button;
  }));
  $("selected-name").textContent = b ? `Band ${b.id} · ${MODES[b.stereo]}` : "No band selected";
  $("selected-name").style.color = b ? colours[b.id - 1] : "";
  for (const key of ["type", "freq", "gain", "q", "slope", "stereo"]) {
    const input = $(key); input.disabled = !b || (key === "gain" && b.type >= 3) || (key === "slope" && ![3, 4].includes(b.type));
    if (document.activeElement !== input) input.value = b ? (key === "freq" ? b.freq.toFixed(1) : key === "gain" ? b.gain.toFixed(1) : key === "q" ? b.q.toFixed(2) : b[key]) : "";
  }
  $("band-enable").disabled = !b; $("band-enable").textContent = b?.on ? "On" : "Off"; $("band-enable").setAttribute("aria-pressed", String(b?.on ?? false));
  $("delete-band").disabled = $("listen").disabled = !b;
  $("add-band").disabled = state.bands.every(b => b.used);
}
function select(id) { if (listening) stopListen(); selected = id; renderControls(); drawGraph(); }
function create(freq = 1000, gain = 0) {
  let id; history.edit(s => { id = addBand(s, clamp(freq, 10, Math.min(22000, sr() * .49)), clamp(gain, -24, 24)); });
  if (id) select(id); else notice("All eight band slots are in use. Delete a band to add another.");
}
function canvasSize(canvas) {
  const rect = canvas.getBoundingClientRect(), ratio = devicePixelRatio;
  const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const ctx = canvas.getContext("2d"); ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { ctx, width: rect.width, height: rect.height };
}
const graphGeometry = () => {
  const { ctx, width, height } = canvasSize($("graph"));
  return { ctx, width, height, left: 42, top: 18, w: width - 60, h: height - 54 };
};
function drawGraph() {
  const { ctx, width, height, left, top, w, h } = graphGeometry(); if (w <= 0) return;
  ctx.clearRect(0, 0, width, height); ctx.font = "10px system-ui";
  for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
    const x = left + xAt(f, w, sr()); ctx.strokeStyle = "#293a31"; ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + h); ctx.stroke();
    ctx.fillStyle = "#7d9587"; ctx.textAlign = "center"; ctx.fillText(f >= 1000 ? `${f / 1000}k` : f, x, height - 12);
  }
  for (const db of [-24, -12, 0, 12, 24]) {
    const y = top + yAt(db, h); ctx.strokeStyle = db === 0 ? "#506547" : "#293a31";
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + w, y); ctx.stroke(); ctx.fillStyle = "#7d9587"; ctx.textAlign = "right"; ctx.fillText(`${db > 0 ? "+" : ""}${db}`, left - 10, y + 3);
  }
  ctx.save(); ctx.beginPath(); ctx.rect(left, top, w, h); ctx.clip();
  const drawSpec = (bins, colour, fill) => {
    ctx.beginPath(); ctx.moveTo(left, top + h);
    for (let px = 0; px <= w; px += 2) {
      const f = freqAt(px, w, sr()), bin = f / (spec.sr / (bins.length * 2));
      const a = Math.max(1, Math.floor(bin)), b = Math.min(bins.length - 1, Math.max(a, Math.ceil(freqAt(Math.min(w, px + 2), w, sr()) / (spec.sr / (bins.length * 2)))));
      let db = -120; for (let k = a; k <= b; k++) db = Math.max(db, bins[k]);
      ctx.lineTo(left + px, top + h * (1 - clamp((db + 90) / 90, 0, 1)));
    }
    if (fill) { ctx.lineTo(left + w, top + h); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.stroke();
  };
  if (spec) { if ($("pre").checked) drawSpec(spec.pre, "#607770", "#5a726d16"); if ($("post").checked) drawSpec(spec.post, "#85b8a6", "#6ba18e1c"); }
  const active = band();
  if (active?.on) {
    ctx.beginPath(); for (let px = 0; px <= w; px += 2) {
      const hband = bandResponse(active, freqAt(px, w, sr()), sr()), db = 20 * Math.log10(Math.max(1e-8, Math.hypot(...hband)));
      const y = top + yAt(db, h); px ? ctx.lineTo(left + px, y) : ctx.moveTo(left + px, y);
    }
    ctx.lineWidth = 1; ctx.strokeStyle = colours[active.id - 1] + "80"; ctx.stroke();
  }
  const split = domain === 0 && history.state.bands.some(b => b.on && b.stereo !== 0);
  for (const mode of split ? [1, 2] : [domain || 1]) {
    ctx.beginPath(); for (let px = 0; px <= w; px += 2) {
      const db = response(history.state, freqAt(px, w, sr()), sr(), mode), y = top + yAt(db, h);
      px ? ctx.lineTo(left + px, y) : ctx.moveTo(left + px, y);
    }
    ctx.lineWidth = 2; ctx.strokeStyle = split && mode === 2 ? "#80c8cb" : "#c9e99b"; ctx.setLineDash(split && mode === 2 ? [5, 4] : []); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
  for (const b of history.state.bands.filter(b => b.used)) {
    const x = left + xAt(Math.min(b.freq, sr() * .49), w, sr()), y = top + yAt(b.type < 3 ? b.gain : 0, h), colour = colours[b.id - 1];
    if (b.id === selected) { ctx.beginPath(); ctx.arc(x, y, 15, 0, 2 * Math.PI); ctx.fillStyle = colour + "20"; ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, b.id === selected ? 9 : 7, 0, 2 * Math.PI); ctx.fillStyle = b.on ? colour : "#1d2b29"; ctx.fill(); ctx.strokeStyle = colour; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = b.on ? "#15231c" : colour; ctx.textAlign = "center"; ctx.font = "bold 9px system-ui"; ctx.fillText(b.id, x, y + 3);
  }
  if (split) { ctx.fillStyle = "#c9e99b"; ctx.textAlign = "left"; ctx.fillText("MID", left + 8, top + 12); ctx.fillStyle = "#80c8cb"; ctx.fillText("SIDE – –", left + 45, top + 12); }
}

const point = e => { const r = $("graph").getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const pointers = new Map();
function hit(p) {
  const { left, top, w, h } = graphGeometry(); let best = null, distance = 25;
  for (const b of history.state.bands.filter(b => b.used)) {
    const d = Math.hypot(p.x - left - xAt(b.freq, w, sr()), p.y - top - yAt(b.type < 3 ? b.gain : 0, h));
    if (d < distance) { best = b.id; distance = d; }
  }
  return best;
}
$("graph").addEventListener("dblclick", e => { const p = point(e), { left, top, w, h } = graphGeometry(); if (hit(p) === null && p.x >= left && p.x <= left + w && p.y >= top && p.y <= top + h) create(freqAt(p.x - left, w, sr()), gainAt(p.y - top, h)); });
$("graph").addEventListener("pointerdown", e => {
  if (e.button !== 0) return;
  finishWheel(); const p = point(e); pointers.set(e.pointerId, p); $("graph").setPointerCapture(e.pointerId);
  if (pointers.size === 1) {
    const id = hit(p); if (id) select(id);
    gesture = id ? { id, start: p, before: structuredClone(history.state), q: band().q, moved: false, pinch: false } : null;
    if (gesture) history.begin();
  } else if (pointers.size === 2 && selected !== null) {
    if (!gesture) { history.begin(); gesture = { id: selected, before: structuredClone(history.state), start: p, moved: false }; }
    const [a, b] = [...pointers.values()]; gesture.pinch = true; gesture.distance = Math.hypot(a.x - b.x, a.y - b.y); gesture.q = band().q;
  }
});
$("graph").addEventListener("pointermove", e => {
  const p = point(e), { left, top, w, h } = graphGeometry();
  const readFreq = freqAt(p.x - left, w, sr()); $("graph-readout").textContent = `${Math.round(readFreq)} Hz`;
  if (!pointers.has(e.pointerId)) return; pointers.set(e.pointerId, p); if (!gesture) return;
  if (gesture.pinch && pointers.size < 2) return;
  const next = structuredClone(history.state), b = next.bands[gesture.id - 1];
  if (gesture.pinch) {
    const [a, c] = [...pointers.values()]; b.q = pinchQ(gesture.q, gesture.distance, Math.hypot(a.x - c.x, a.y - c.y)); gesture.moved = true;
  } else {
    const dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 5) return; gesture.moved = true;
    const initial = gesture.before.bands[gesture.id - 1], fine = e.shiftKey ? .1 : 1;
    b.freq = freqAt(xAt(initial.freq, w, sr()) + dx * fine, w, sr());
    if (b.type < 3) b.gain = clamp(initial.gain - dy * fine / h * 48, -24, 24);
  }
  history.preview(next);
});
let lastTap = null;
$("graph").addEventListener("pointerup", e => {
  const p = point(e); pointers.delete(e.pointerId);
  if (!pointers.size) {
    if (gesture) { history.commit(); gesture = null; }
    else if (e.pointerType === "touch") {
      const now = performance.now(); if (lastTap && now - lastTap.at < 350 && Math.hypot(p.x - lastTap.p.x, p.y - lastTap.p.y) < 25) {
        const { left, top, w, h } = graphGeometry(); if (p.x >= left && p.x <= left + w && p.y >= top && p.y <= top + h) create(freqAt(p.x - left, w, sr()), gainAt(p.y - top, h)); lastTap = null;
      } else lastTap = { at: now, p };
    }
  }
});
const cancelGesture = () => { if (gesture) history.cancel(); gesture = null; pointers.clear(); };
$("graph").addEventListener("pointercancel", cancelGesture);
$("graph").addEventListener("lostpointercapture", () => { if (!pointers.size && gesture) cancelGesture(); });
function finishWheel() { if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = null; history.commit(); } }
$("graph").addEventListener("wheel", e => {
  if (!band()) return; e.preventDefault(); if (!wheelTimer) history.begin(); clearTimeout(wheelTimer);
  const next = structuredClone(history.state); next.bands[selected - 1].q = clamp(band().q * Math.exp(e.deltaY * .003), .1, 18); history.preview(next);
  wheelTimer = setTimeout(() => { wheelTimer = null; history.commit(); }, 180);
}, { passive: false });
$("graph").addEventListener("keydown", e => {
  if (e.key === "Escape") { cancelGesture(); stopListen(); return; }
  if (!band() || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Delete"].includes(e.key)) return;
  e.preventDefault(); if (e.key === "Delete") { $("delete-band").click(); return; }
  const scale = e.shiftKey ? .1 : 1;
  history.edit(s => { const b = s.bands[selected - 1];
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") b.freq = clamp(b.freq * 2 ** ((e.key === "ArrowLeft" ? -1 : 1) * scale / 24), 10, Math.min(22000, sr() * .49));
    else if (b.type < 3) b.gain = clamp(b.gain + (e.key === "ArrowUp" ? 1 : -1) * .25 * scale, -24, 24);
  });
});

for (const [id, values] of [["type", TYPES], ["slope", SLOPES.map(s => `${s} dB/oct`)], ["stereo", MODES]]) {
  $(id).replaceChildren(...values.map((text, value) => new Option(text, value)));
}
for (const key of ["type", "freq", "gain", "q", "slope", "stereo"]) $(key).addEventListener("change", () => {
  if (!band()) return;
  const value = Number($(key).value), ranges = { freq: [10, Math.min(22000, sr() * .49)], gain: [-24, 24], q: [.1, 18], type: [0, 5], slope: [0, 5], stereo: [0, 2] };
  if (!Number.isFinite(value) || $(key).value === "") { notice("Enter a valid number."); $(key).blur(); renderControls(); return; }
  history.edit(s => { s.bands[selected - 1][key] = clamp(value, ...ranges[key]); }); $(key).blur(); renderControls();
});
$("output").addEventListener("change", () => { const value = Number($("output").value); if (Number.isFinite(value) && $("output").value !== "") history.edit(s => { s.output = clamp(value, -24, 24); }); $("output").blur(); renderControls(); });
$("add-band").onclick = () => create(); $("band-enable").onclick = () => history.edit(s => { s.bands[selected - 1].on = !s.bands[selected - 1].on; });
$("delete-band").onclick = () => { stopListen(); history.edit(s => { Object.assign(s.bands[selected - 1], { on: false, used: false }); }); selected = history.state.bands.find(b => b.used)?.id ?? null; renderControls(); drawGraph(); };
$("undo").onclick = () => { finishWheel(); history.undo(); }; $("redo").onclick = () => { finishWheel(); history.redo(); };
$("bypass").onclick = () => history.edit(s => { s.bypass = !s.bypass; });
$("ab").onclick = () => {
  finishWheel(); stopListen(); abStates[abSlot] = structuredClone(history.state); abSlot = 1 - abSlot;
  history.edit(s => Object.assign(s, structuredClone(abStates[abSlot])));
  $("ab").innerHTML = `A / B <strong>${abSlot ? "B" : "A"}</strong>`; $("ab").setAttribute("aria-pressed", String(!!abSlot)); $("copy-ab").textContent = `Copy → ${abSlot ? "A" : "B"}`;
};
$("copy-ab").onclick = () => { abStates[1 - abSlot] = structuredClone(history.state); notice(`Copied settings to ${abSlot ? "A" : "B"}.`); };
$("listen").addEventListener("pointerdown", safe(async e => { if (!band()) return; const request = ++listenRequest; $("listen").setPointerCapture(e.pointerId); await host.start(history.state); audioReady(); if (request !== listenRequest) return; listening = true; host.listen(band()); $("listen").setAttribute("aria-pressed", "true"); }));
for (const event of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) $("listen").addEventListener(event, stopListen);
$("listen").addEventListener("keydown", safe(async e => { if ((e.key === " " || e.key === "Enter") && !e.repeat && band()) { e.preventDefault(); const request = ++listenRequest; await host.start(history.state); if (request !== listenRequest) return; listening = true; host.listen(band()); } }));
$("listen").addEventListener("keyup", stopListen);
window.addEventListener("blur", () => { stopListen(); cancelGesture(); });
document.addEventListener("visibilitychange", () => { stopListen(); configureAnalysis(); });
document.addEventListener("keydown", e => {
  if (e.target.matches("input,select,textarea")) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); finishWheel(); e.shiftKey ? history.redo() : history.undo(); }
  if (e.key === "Escape") { cancelGesture(); stopListen(); }
});
$("analyzer-mode").onchange = () => { domain = Number($("analyzer-mode").value); configureAnalysis(); spec = null; drawGraph(); };
$("resolution").onchange = () => { resolution = Number($("resolution").value); configureAnalysis(); };
$("freeze").onclick = () => { frozen = !frozen; $("freeze").setAttribute("aria-pressed", String(frozen)); configureAnalysis(); };
$("pre").onchange = $("post").onchange = drawGraph;
$("audio-start").onclick = safe(async () => { await host.start(history.state); audioReady(); notice("Audio enabled. Load a song or choose a test signal."); });
$("match").onclick = safe(() => { stopListen(); host.match(); matchPending = true; $("match").disabled = true; $("match").textContent = "Measuring… 5 s"; notice("Comparing input and output level. Changing EQ settings cancels this measurement."); });

function refreshPresets() {
  $("presets").replaceChildren(new Option("Default · Flat", ""), ...presets.map((p, i) => new Option(p.name, String(i))));
}
try { presets = JSON.parse(localStorage.getItem("proeq-presets-v1") ?? "[]"); if (!Array.isArray(presets)) presets = []; presets = presets.filter(p => { try { validateState(p.state); return typeof p.name === "string"; } catch { return false; } }); } catch { presets = []; }
refreshPresets();
$("presets").onchange = () => { finishWheel(); stopListen(); const value = $("presets").value; const state = value === "" ? defaults() : presets[Number(value)].state; history.edit(s => Object.assign(s, structuredClone(state))); selected = state.bands.find(b => b.used)?.id ?? null; renderControls(); drawGraph(); };
$("save-preset").onclick = () => { $("save-dialog").showModal(); $("preset-name").focus(); };
$("save-dialog").addEventListener("close", safe(() => {
  if ($("save-dialog").returnValue !== "save") return;
  const name = $("preset-name").value.trim(); if (!name) return;
  const p = { name, state: validateState(history.state) }, index = presets.findIndex(p => p.name === name);
  const next = presets.slice(); index < 0 ? next.push(p) : next.splice(index, 1, p);
  localStorage.setItem("proeq-presets-v1", JSON.stringify(next)); presets = next; refreshPresets(); $("presets").value = String(index < 0 ? presets.length - 1 : index); notice(`Saved “${name}” locally.`);
}));
$("export-preset").onclick = () => download(JSON.stringify({ name: "Pro EQ preset", state: history.state }, null, 2), "proeq-preset.json", "application/json");
$("import-preset").onclick = () => $("preset-file").click();
$("preset-file").onchange = safe(async () => { const file = $("preset-file").files[0]; if (!file) return; if (file.size > 100000) throw new Error("Preset file is too large."); const input = JSON.parse(await file.text()); const state = validateState(input.state ?? input); history.edit(s => Object.assign(s, state)); selected = state.bands.find(b => b.used)?.id ?? null; renderControls(); drawGraph(); $("preset-file").value = ""; notice("Preset imported."); });
$("audio-file").onchange = safe(async () => { const file = $("audio-file").files[0]; if (!file) return; $("play").disabled = true; $("export-wav").disabled = true; await host.load(file, history.state); $("play").textContent = "▶ Play"; });
$("test-signal").onchange = safe(async () => { const kind = $("test-signal").value; if (!kind) return; await host.signal(kind, history.state); $("play").textContent = "Ⅱ Pause"; notice("Test signal playing."); $("test-signal").value = ""; });
$("play").onclick = safe(async () => { if (host.playing) { host.pause(); cancelMatch(); } else await host.play(); $("play").textContent = host.playing ? "Ⅱ Pause" : "▶ Play"; });
$("loop").onclick = safe(async () => { if (!host.duration) { host.loop = !host.loop; } else await host.setLoop(host.loopStart, host.loopEnd, !host.loop); $("loop").textContent = host.loop ? "Loop on" : "Loop off"; $("loop").setAttribute("aria-pressed", String(host.loop)); });
const loopChanged = safe(async () => { await host.setLoop(Number($("loop-start").value), Number($("loop-end").value)); drawWave(); });
$("loop-start").onchange = $("loop-end").onchange = loopChanged;
$("export-wav").onclick = safe(async () => {
  $("export-wav").disabled = true; notice("Rendering loop WAV…");
  try { const wav = await host.exportLoop(history.state); download(wav, "proeq-loop.wav", "audio/wav"); notice("Loop exported as 32-bit float WAV without normalization or limiting."); }
  finally { $("export-wav").disabled = !host.buffer; }
});
function drawWave() {
  const { ctx, width: w, height: h } = canvasSize($("waveform")); if (w <= 0 || h <= 0) return;
  ctx.clearRect(0, 0, w, h);
  if (!host.duration) { ctx.fillStyle = "#536c60"; ctx.font = "11px system-ui"; ctx.textAlign = "center"; ctx.fillText("A song, a loop, a fresh pair of ears.", w / 2, h / 2 + 4); return; }
  const start = (waveDrag?.start ?? host.loopStart) / host.duration * w, end = (waveDrag?.end ?? host.loopEnd) / host.duration * w;
  ctx.fillStyle = "#799e7620"; ctx.fillRect(start, 0, end - start, h);
  if (host.peaks) {
    ctx.strokeStyle = "#739c82"; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 0; x < w; x += 2) { const a = host.peaks[Math.min(host.peaks.length - 1, Math.floor(x / w * host.peaks.length))]; ctx.moveTo(x, h / 2 - a * h * .45); ctx.lineTo(x, h / 2 + a * h * .45); } ctx.stroke();
  } else { ctx.fillStyle = "#739c82"; ctx.font = "11px system-ui"; ctx.textAlign = "center"; ctx.fillText("Streaming · waveform unavailable", w / 2, h / 2); }
  ctx.strokeStyle = "#c9e99b"; ctx.lineWidth = 2;
  for (const x of [start, end]) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); ctx.fillStyle = "#c9e99b"; ctx.fillRect(clamp(x - 4, 0, w - 8), 0, 8, 14); }
  const play = host.position() / host.duration * w; ctx.strokeStyle = "#e6e4d7"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(play, 0); ctx.lineTo(play, h); ctx.stroke();
}
let waveDrag = null;
$("waveform").onpointerdown = safe(async e => {
  if (!host.duration) return;
  const rect = $("waveform").getBoundingClientRect(), x = e.clientX - rect.left, t = clamp(x / rect.width * host.duration, 0, host.duration);
  const start = host.loopStart / host.duration * rect.width, end = host.loopEnd / host.duration * rect.width;
  const nearStart = Math.abs(x - start) < 20, nearEnd = Math.abs(x - end) < 20;
  if (nearStart || nearEnd) { waveDrag = { id: e.pointerId, which: nearStart && (!nearEnd || Math.abs(x - start) < Math.abs(x - end)) ? "start" : "end", start: host.loopStart, end: host.loopEnd }; $("waveform").setPointerCapture(e.pointerId); }
  else await host.seek(t);
});
$("waveform").onpointermove = e => {
  if (!waveDrag || waveDrag.id !== e.pointerId) return;
  const rect = $("waveform").getBoundingClientRect(), t = clamp((e.clientX - rect.left) / rect.width * host.duration, 0, host.duration);
  if (waveDrag.which === "start") waveDrag.start = Math.min(t, waveDrag.end - .02); else waveDrag.end = Math.max(t, waveDrag.start + .02);
  $("loop-start").value = waveDrag.start.toFixed(2); $("loop-end").value = waveDrag.end.toFixed(2);
  drawWave();
};
$("waveform").onpointerup = safe(async e => { if (!waveDrag || waveDrag.id !== e.pointerId) return; const { start, end } = waveDrag; waveDrag = null; await host.setLoop(start, end); drawWave(); });
$("waveform").onpointercancel = () => { waveDrag = null; $("loop-start").value = host.loopStart.toFixed(2); $("loop-end").value = host.loopEnd.toFixed(2); };
$("waveform").onkeydown = safe(async e => { if (["ArrowLeft", "ArrowRight"].includes(e.key)) { e.preventDefault(); await host.seek(host.position() + (e.key === "ArrowLeft" ? -1 : 1)); } });
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
let lastWave = 0;
function animate(now) { if (document.visibilityState === "visible" && now - lastWave > 80) { $("time").textContent = `${fmt(host.position())} / ${fmt(host.duration)}`; drawWave(); lastWave = now; } requestAnimationFrame(animate); }
new ResizeObserver(() => { drawGraph(); drawWave(); }).observe($("app"));
history.onChange(history.state); requestAnimationFrame(animate);
