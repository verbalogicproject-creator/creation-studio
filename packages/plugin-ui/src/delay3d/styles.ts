// Kept with the face so every host (including detached faces and SSR) gets its scoped compact layout.
export const DELAY3D_CSS = `
.pf.pf-delay3d { min-height: 0; display: flex; flex-direction: column; gap: 10px; }
.pf-delay3d .pf-face-head { height: 38px; flex: none; margin: 0; }
.pf-delay3d .pf-presets-wrap { flex: 1; min-width: 0; }
.pf-delay3d .pf-presets-wrap > .pf-preset-panel, .pf-delay3d .pf-presets-wrap > .pf-error { position: absolute; left: 12px; right: 12px; z-index: 10; }
.pf-delay3d .pf-bezel { display: block; height: 188px; flex: none; }
.pf-delay3d .pf-glass { min-height: 0; height: 172px; }
.pf-delay3d .pf-d3-glass { display: grid; grid-template-columns: 216px minmax(0, 1fr); height: 172px; }
.pf-delay3d .pf-d3-listener { display: block; width: 216px; height: 172px; touch-action: none; border-right: 1px solid var(--pf-chassis); }
.pf-delay3d .pf-d3-grid { stroke: var(--pf-legend-dim); opacity: .2; fill: none; }
.pf-delay3d .pf-d3-handle { fill: var(--pf-chassis); stroke: var(--pf-trace); stroke-width: 1.5; cursor: move; }
.pf-delay3d .pf-d3-live { fill: var(--pf-patina); pointer-events: none; }
.pf-delay3d .pf-d3-overview { padding: 5px 12px; min-width: 0; }
.pf-delay3d .pf-d3-summary { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; color: var(--pf-legend); }
.pf-delay3d .pf-d3-summary th { height: 18px; font-size: 11px; font-weight: 400; color: var(--pf-legend-dim); text-align: right; }
.pf-delay3d .pf-d3-summary td { height: 23px; text-align: right; border-top: 1px solid var(--pf-chassis); }
.pf-delay3d .pf-d3-summary th:first-child, .pf-delay3d .pf-d3-summary td:first-child { width: 46px; text-align: left; }
.pf-delay3d .pf-d3-off { opacity: .48; }
.pf-delay3d .pf-d3-ruler { display: block; width: 100%; height: 30px; margin-top: 2px; }
.pf-delay3d .pf-d3-note { margin: 0; font-size: 12px; line-height: 16px; color: var(--pf-legend-dim); }
.pf-delay3d .pf-d3-orbit-note { font-size: 11px; line-height: 16px; }
.pf-delay3d .pf-tabbed { flex: none; }
.pf-delay3d .pf-tabpanels > [role="tabpanel"] { overflow: visible; }
.pf-delay3d .pf-d3-panel { height: 100%; padding: 8px; display: flex; flex-direction: column; gap: 12px; }
.pf-delay3d .pf-d3-taps { gap: 4px; }
.pf-delay3d .pf-d3-time { display: grid; grid-template-columns: minmax(0, 1fr) 156px 156px; align-items: center; gap: 12px; height: 70px; flex: none; }
.pf-delay3d .pf-d3-sync .pf-seg-field { display: flex; }
.pf-delay3d .pf-d3-sync .pf-segments { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); max-width: none; }
.pf-delay3d .pf-d3-sync .pf-seg { padding: 0 4px; white-space: nowrap; }
.pf-delay3d .pf-d3-strip { display: grid; gap: 2px; }
.pf-delay3d .pf-d3-row { display: grid; grid-template-columns: 42px repeat(4, minmax(0, 1fr)); gap: 8px; align-items: center; height: 40px; border-top: 1px solid var(--pf-chassis); }
.pf-delay3d .pf-d3-row-title { font-size: 12px; color: var(--pf-legend); }
.pf-delay3d .pf-d3-row-title small { display: block; color: var(--pf-legend-dim); font-size: 11px; }
.pf-delay3d .pf-d3-row .pf-knob, .pf-delay3d .pf-d3-time .pf-knob { display: grid; grid-template-columns: 40px 72px minmax(0, 1fr); grid-template-rows: 14px 26px; gap: 0 5px; min-width: 0; align-items: center; justify-items: start; }
.pf-delay3d .pf-d3-time .pf-knob { grid-template-columns: 40px 72px; grid-template-rows: 14px 22px 14px; }
.pf-delay3d .pf-d3-row .pf-dial, .pf-delay3d .pf-d3-time .pf-dial { grid-column: 1; grid-row: 1 / -1; }
.pf-delay3d .pf-d3-row .pf-legend, .pf-delay3d .pf-d3-time .pf-legend { grid-column: 2 / -1; grid-row: 1; white-space: nowrap; }
.pf-delay3d .pf-d3-row .pf-entry, .pf-delay3d .pf-d3-time .pf-entry { grid-column: 2; grid-row: 2; }
.pf-delay3d .pf-d3-row .pf-live { grid-column: 3; grid-row: 2; white-space: nowrap; }
.pf-delay3d .pf-d3-time .pf-live { grid-column: 2; grid-row: 3; }
.pf-delay3d .pf-d3-controls { display: flex; align-items: flex-start; gap: 24px; }
.pf-delay3d .pf-d3-controls .pf-knob { min-width: 96px; }
.pf-delay3d .pf-d3-space-top { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 24px; align-items: start; }
.pf-delay3d .pf-d3-mode { display: flex; flex-direction: column; gap: 8px; }
`;
