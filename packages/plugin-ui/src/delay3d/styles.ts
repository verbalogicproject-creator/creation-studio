// Kept with the face so every host (including detached faces and SSR) gets its scoped compact layout.
export const DELAY3D_CSS = `
.pf.pf-delay3d { min-height: 0; padding: 8px; display: flex; flex-direction: column; gap: 7px; }
.pf-delay3d .pf-face-head { height: 38px; flex: none; margin: 0; }
.pf-delay3d .pf-presets-wrap { flex: 1; min-width: 0; }
.pf-delay3d .pf-presets-wrap > .pf-preset-panel, .pf-delay3d .pf-presets-wrap > .pf-error { position: absolute; left: 8px; right: 8px; z-index: 10; }
.pf-delay3d .pf-bezel { display: block; height: 218px; flex: none; }
.pf-delay3d .pf-glass { min-height: 0; height: 202px; }
.pf-delay3d .pf-d3-glass { display: grid; grid-template-columns: 202px minmax(0, 1fr); gap: 12px; height: 202px; }
.pf-delay3d .pf-d3-listener { display: block; width: 202px; height: 202px; touch-action: none; }
.pf-delay3d .pf-d3-field { fill: color-mix(in srgb, var(--pf-legend-dim) 4%, transparent); stroke: var(--pf-legend-dim); stroke-opacity: .3; }
.pf-delay3d .pf-d3-grid { stroke: var(--pf-legend-dim); opacity: .2; fill: none; }
.pf-delay3d .pf-d3-handle { fill: var(--pf-chassis); stroke: var(--pf-trace); stroke-width: 1.5; cursor: move; }
.pf-delay3d .pf-d3-live { fill: var(--pf-patina); pointer-events: none; }
.pf-delay3d .pf-d3-off { opacity: .48; }
.pf-delay3d .pf-d3-time-display { min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 8px; padding: 12px 16px; }
.pf-delay3d .pf-d3-ruler { display: block; width: 100%; height: 154px; }
.pf-delay3d .pf-d3-note { margin: 0; font-size: 12px; line-height: 16px; color: var(--pf-legend-dim); }
.pf-delay3d .pf-d3-orbit-note { font-size: 10px; line-height: 12px; pointer-events: none; }
.pf-delay3d .pf-tabbed { flex: none; }
.pf-delay3d .pf-tabpanels > [role="tabpanel"] { overflow: visible; }
.pf-delay3d .pf-d3-panel { height: 100%; padding: 4px; display: flex; flex-direction: column; gap: 8px; }
.pf-delay3d .pf-d3-taps { gap: 2px; }
.pf-delay3d .pf-d3-time { display: grid; grid-template-columns: 200px 184px 156px; align-items: center; gap: 16px; height: 36px; flex: none; }
.pf-delay3d .pf-d3-time-choice { position: relative; }
.pf-delay3d .pf-d3-time-choice > summary { height: 28px; padding: 0 8px; display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; background: var(--pf-glass); border-radius: var(--pf-r-control); }
.pf-delay3d .pf-d3-time-choice > summary::-webkit-details-marker { display: none; }
.pf-delay3d .pf-d3-time-choice > summary > span:first-child { color: var(--pf-legend-dim); font-size: 11px; }
.pf-delay3d .pf-d3-time-choice > summary b { font-weight: 400; margin-right: auto; }
.pf-delay3d .pf-d3-time-choice > summary::after { content: ""; width: 6px; height: 6px; border-right: 1px solid var(--pf-legend-dim); border-bottom: 1px solid var(--pf-legend-dim); transform: rotate(45deg); }
.pf-delay3d .pf-d3-time-options { position: absolute; bottom: calc(100% + 4px); left: 0; width: 280px; padding: 8px; z-index: 10; background: var(--pf-plate); border: 1px solid var(--pf-tint); border-radius: var(--pf-r-plate); box-shadow: 0 4px 12px #0008; }
.pf-delay3d .pf-d3-time-options .pf-seg-field { display: flex; }
.pf-delay3d .pf-d3-time-options .pf-segments { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: none; }
.pf-delay3d .pf-d3-sync .pf-seg-field { display: flex; }
.pf-delay3d .pf-d3-sync .pf-segments { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); max-width: none; }
.pf-delay3d .pf-d3-sync .pf-seg { padding: 0 4px; white-space: nowrap; }
.pf-delay3d .pf-d3-strip { display: grid; gap: 1px; }
.pf-delay3d .pf-d3-row, .pf-delay3d .pf-d3-columns { display: grid; grid-template-columns: 24px repeat(4, minmax(0, 1fr)); gap: 8px; align-items: center; }
.pf-delay3d .pf-d3-columns { height: 14px; font-size: 11px; color: var(--pf-legend-dim); }
.pf-delay3d .pf-d3-row { height: 36px; }
.pf-delay3d .pf-d3-row-title { font-size: 12px; text-align: center; color: var(--pf-legend); }
.pf-delay3d .pf-dial, .pf-delay3d .pf-dial svg { width: 36px !important; height: 36px !important; }
.pf-delay3d .pf-d3-row .pf-knob, .pf-delay3d .pf-d3-time .pf-knob { position: relative; display: grid; grid-template-columns: 36px 72px minmax(0, 1fr); grid-template-rows: 22px 14px; gap: 0 5px; min-width: 0; align-items: center; justify-items: start; }
.pf-delay3d .pf-d3-time .pf-knob { grid-template-rows: 14px 22px; }
.pf-delay3d .pf-d3-row .pf-dial, .pf-delay3d .pf-d3-time .pf-dial { grid-column: 1; grid-row: 1 / -1; }
/* Hide only the repeated text. Kit ports and cable counts remain visible and accessible names stay on dial/entry. */
.pf-delay3d .pf-d3-row .pf-legend { position: absolute; right: 4px; top: 12px; font-size: 0; gap: 4px; }
.pf-delay3d .pf-d3-row .pf-cable-count { font-size: 10px; }
.pf-delay3d .pf-d3-time .pf-legend { grid-column: 2 / -1; grid-row: 1; white-space: nowrap; }
.pf-delay3d .pf-d3-row .pf-entry { grid-column: 2; grid-row: 1; }
.pf-delay3d .pf-d3-row .pf-live { grid-column: 2 / -1; grid-row: 2; white-space: nowrap; }
.pf-delay3d .pf-d3-time .pf-entry { grid-column: 2; grid-row: 2; }
.pf-delay3d .pf-d3-time .pf-live { grid-column: 3; grid-row: 2; white-space: nowrap; }
.pf-delay3d .pf-d3-controls { display: flex; align-items: flex-start; gap: 24px; }
.pf-delay3d .pf-d3-controls .pf-knob { min-width: 96px; }
.pf-delay3d .pf-d3-space-top { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 24px; align-items: start; }
.pf-delay3d .pf-d3-mode { display: flex; flex-direction: column; gap: 8px; }
`;
