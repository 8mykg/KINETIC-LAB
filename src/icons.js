// Unified crisp 1.75px stroke SVG icons (zero emoji, Algodoo / CAD laboratory aesthetic)

const svg = (inner, size = 18) =>
  `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  // Transport & controls
  play: svg('<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>', 14),
  pause: svg('<rect x="5" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/>', 14),
  step: svg('<polygon points="5 5 14 12 5 19 5 5" fill="currentColor" stroke="none"/><line x1="18" y1="5" x2="18" y2="19"/>', 14),
  gravityDown: svg('<line x1="12" y1="4" x2="12" y2="18"/><polyline points="7 13 12 18 17 13"/><line x1="5" y1="21" x2="19" y2="21"/>', 15),
  gravityMoon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/>', 15),
  gravityZero: svg('<circle cx="12" cy="12" r="7" stroke-dasharray="3 3"/><circle cx="12" cy="12" r="2"/>', 15),
  gravityUp: svg('<line x1="12" y1="20" x2="12" y2="6"/><polyline points="7 11 12 6 17 11"/><line x1="5" y1="3" x2="19" y2="3"/>', 15),
  soundOn: svg('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9 9 0 0 1 0 13"/>', 15),
  soundOff: svg('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>', 15),
  snap: svg('<path d="M4 9h16M4 15h16M9 4v16M15 4v16"/><circle cx="9" cy="9" r="2" fill="currentColor"/>', 15),
  thermo: svg('<path d="M14 14.76V5a2 2 0 0 0-4 0v9.76a4 4 0 1 0 4 0z"/><circle cx="12" cy="17.5" r="1.5" fill="currentColor" stroke="none"/><line x1="12" y1="10" x2="12" y2="16"/>', 15),
  viz: svg('<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 15),
  bounds: svg('<rect x="3.5" y="4" width="17" height="16" rx="2" stroke-dasharray="3.5 2.5"/><line x1="3.5" y1="20" x2="20.5" y2="20" stroke-width="2.2"/>', 15),
  palette: svg('<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="14" r="1.2" fill="currentColor" stroke="none"/><path d="M14.5 14.5a2.2 2.2 0 1 0 3.2 2.5"/>', 15),
  follow: svg('<circle cx="12" cy="12" r="3.2"/><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/>', 14),
  vfx: svg('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/>', 15),
  settings: svg('<line x1="4" y1="6" x2="20" y2="6"/><circle cx="9" cy="6" r="2.2" fill="#0f172a"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2.2" fill="#0f172a"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="10" cy="18" r="2.2" fill="#0f172a"/>', 15),
  warning: svg('<path d="M10.3 3.8L1.8 18.5a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13.5"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/>', 18),
  wind: svg('<path d="M9.59 4.59A2 2 0 1 1 11 8H2"/><path d="M12.59 19.41A2 2 0 1 0 14 16H2"/><path d="M17.73 7.73A2.5 2.5 0 1 1 19.5 12H2"/>', 15),
  undo: svg('<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>', 14),
  redo: svg('<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>', 14),
  saveJson: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>', 14),
  loadJson: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>', 14),
  reset: svg('<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>', 14),
  trash: svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>', 14),
  clearWater: svg('<path d="M12 3.2C12 3.2 6.5 9.6 6.5 14a5.5 5.5 0 0 0 10.1 3"/><line x1="4" y1="4" x2="20" y2="20"/>', 14),
  center: svg('<circle cx="12" cy="12" r="7"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/>', 15),
  duplicate: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', 14),
  close: svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', 14),
  star: svg('<polygon points="12 2.5 14.9 8.4 21.4 9.3 16.7 13.9 17.8 20.4 12 17.3 6.2 20.4 7.3 13.9 2.6 9.3 9.1 8.4 12 2.5"/>', 12),
  starFilled: svg('<polygon points="12 2.5 14.9 8.4 21.4 9.3 16.7 13.9 17.8 20.4 12 17.3 6.2 20.4 7.3 13.9 2.6 9.3 9.1 8.4 12 2.5" fill="currentColor"/>', 12),

  // Tools - Interact & Constraints
  grab: svg('<path d="M5 3l14 9-6.5 1.5L10 20 5 3z"/>'),
  boom: svg('<polygon points="12 2 14.8 8.2 21.5 7 16.8 12 21.5 17 14.8 15.8 12 22 9.2 15.8 2.5 17 7.2 12 2.5 7 9.2 8.2 12 2"/>'),
  pin: svg('<circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/>'),
  bolt: svg('<polygon points="12 3 19.8 7.5 19.8 16.5 12 21 4.2 16.5 4.2 7.5"/><circle cx="12" cy="12" r="3.2"/><line x1="9.8" y1="9.8" x2="14.2" y2="14.2"/>'),
  spring: svg('<circle cx="4" cy="12" r="2"/><circle cx="20" cy="12" r="2"/><polyline points="6 12 8 6 10.5 18 13.5 6 16 18 18 12"/>'),
  rope: svg('<circle cx="5" cy="6" r="2.2"/><circle cx="19" cy="18" r="2.2"/><path d="M6.5 7.5C9 13 15 11 17.5 16.5"/>'),
  noCollide: svg('<rect x="3.5" y="3.5" width="11" height="11" rx="2"/><rect x="9.5" y="9.5" width="11" height="11" rx="2" stroke-dasharray="2.5 2"/><line x1="4" y1="20" x2="20" y2="4"/>'),
  erase: svg('<path d="M19 20H8.5l-5-5a2 2 0 0 1 0-2.8l8.8-8.8a2 2 0 0 1 2.8 0l5.5 5.5a2 2 0 0 1 0 2.8L13.5 19"/><line x1="10" y1="7" x2="17" y2="14"/>'),

  // Tools - Materials
  wood: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="10" height="10"/><line x1="7" y1="7" x2="17" y2="17"/>'),
  metal: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="7" cy="9" r="1" fill="currentColor"/><circle cx="17" cy="9" r="1" fill="currentColor"/><circle cx="7" cy="15" r="1" fill="currentColor"/><circle cx="17" cy="15" r="1" fill="currentColor"/>'),
  glass: svg('<rect x="5" y="3" width="14" height="18" rx="1.5"/><line x1="8" y1="9" x2="13" y2="6"/><line x1="10" y1="14" x2="16" y2="10"/>'),
  domino: svg('<rect x="7" y="2.5" width="10" height="19" rx="2"/><line x1="7" y1="12" x2="17" y2="12"/><circle cx="12" cy="7.5" r="1.2" fill="currentColor"/><circle cx="12" cy="16.5" r="1.2" fill="currentColor"/>'),
  ball: svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 7.5a5 5 0 0 1 6 0"/><line x1="12" y1="12" x2="19" y2="12"/>'),
  metalBall: svg('<circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.18"/><circle cx="12" cy="12" r="9"/><path d="M8.5 8.5a4.5 4.5 0 0 1 5-1"/>'),
  wall: svg('<line x1="3" y1="18" x2="21" y2="6" stroke-width="4"/><line x1="3" y1="18" x2="21" y2="6" stroke="#0f172a" stroke-width="1"/>'),
  water: svg('<path d="M12 3.2C12 3.2 5.5 10.2 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10.2 12 3.2 12 3.2z"/><path d="M9 14.8a3.2 3.2 0 0 0 2.5 2.6"/>'),
  ice: svg('<polygon points="12 2.5 20 7.2 20 16.8 12 21.5 4 16.8 4 7.2"/><line x1="12" y1="2.5" x2="12" y2="21.5"/><line x1="4" y1="7.2" x2="20" y2="16.8"/><line x1="20" y1="7.2" x2="4" y2="16.8"/>'),
  polygon: svg('<polygon points="5 4 19 6 15 13 20 19 8 20 3 12"/><circle cx="5" cy="4" r="1.4" fill="currentColor"/><circle cx="19" cy="6" r="1.4" fill="currentColor"/><circle cx="20" cy="19" r="1.4" fill="currentColor"/><circle cx="8" cy="20" r="1.4" fill="currentColor"/>'),

  // Tools - Explosives
  tnt: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="15" y1="4" x2="15" y2="20"/>'),
  bomb: svg('<circle cx="11" cy="14" r="7"/><path d="M15 8l2-2"/><path d="M18 3l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" fill="currentColor" stroke="none"/>'),
  mine: svg('<path d="M3 18h18v-3a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v3z"/><rect x="8" y="9" width="8" height="4" rx="1"/><line x1="12" y1="5" x2="12" y2="7"/>'),
  laser: svg('<rect x="2" y="8" width="9" height="8" rx="1.5"/><line x1="11" y1="12" x2="22" y2="12" stroke="#ff2e63" stroke-width="2.4"/><circle cx="21" cy="12" r="1.8" fill="#ff2e63" stroke="none"/>'),
  mirror: svg('<line x1="6" y1="20" x2="18" y2="4" stroke-width="3.2"/><line x1="10" y1="20" x2="20" y2="6.5" stroke-width="1.2" opacity="0.55"/><polyline points="4 8 10.5 11.5 5 15" stroke="#38bdf8" stroke-width="1.6"/>'),
  prism: svg('<polygon points="12 3.5 21 19.5 3 19.5"/><line x1="1.5" y1="13" x2="7.5" y2="13" stroke="#f8fafc" stroke-width="1.6"/><line x1="16.5" y1="12" x2="22.5" y2="9.5" stroke="#ff2e63" stroke-width="1.4"/><line x1="17" y1="14" x2="22.5" y2="14" stroke="#22c55e" stroke-width="1.4"/><line x1="17.5" y1="16" x2="22.5" y2="18.5" stroke="#3b82f6" stroke-width="1.4"/>'),
  photoSensor: svg('<rect x="8" y="6" width="12" height="12" rx="2"/><path d="M8 8.5a4 4 0 0 0 0 7" fill="currentColor" fill-opacity="0.22"/><line x1="2" y1="12" x2="5.5" y2="12" stroke="#38bdf8" stroke-width="2"/><polyline points="14.5 9.5 12.5 12 15 12 13.5 14.5"/>'),
  thermal: svg('<path d="M12 2.8c1.5 3 4.8 5.2 4.8 9.2a4.8 4.8 0 0 1-9.6 0c0-1.9.9-3.6 1.9-5 0 1.4.8 2.2 1.7 2.2-.2-2.2.4-4.5 1.2-6.4z"/><path d="M12 16.5a2 2 0 0 1-2-2c0-1.1 1.1-2.2 2-3.2.9 1 2 2.1 2 3.2a2 2 0 0 1-2 2z" fill="currentColor" stroke="none"/>'),
  blackhole: svg('<circle cx="12" cy="12" r="3.5" fill="currentColor"/><path d="M12 3a9 9 0 0 1 8.5 6"/><path d="M21 12a9 9 0 0 1-6 8.5"/><path d="M12 21a9 9 0 0 1-8.5-6"/><path d="M3 12a9 9 0 0 1 6-8.5"/>'),

  // Tools - Gizmos
  gear: svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"/><circle cx="12" cy="12" r="6.5"/>'),
  belt: svg('<circle cx="7" cy="12" r="3.5"/><circle cx="17.5" cy="12" r="2.5"/><line x1="7" y1="8.5" x2="17.5" y2="9.5"/><line x1="7" y1="15.5" x2="17.5" y2="14.5"/><circle cx="7" cy="12" r="1" fill="currentColor"/><circle cx="17.5" cy="12" r="0.8" fill="currentColor"/>'),
  conveyor: svg('<rect x="2" y="7" width="20" height="10" rx="5"/><polyline points="8 9.5 11 12 8 14.5"/><polyline points="13.5 9.5 16.5 12 13.5 14.5"/>'),
  bouncer: svg('<rect x="3" y="14" width="18" height="6" rx="2"/><polyline points="8 10 12 5 16 10"/><line x1="12" y1="5" x2="12" y2="12"/>'),
  spawner: svg('<rect x="3" y="5" width="13" height="14" rx="2"/><polyline points="16 9 21 12 16 15"/><line x1="7" y1="12" x2="12" y2="12"/><line x1="9.5" y1="9.5" x2="9.5" y2="14.5"/>'),
  void: svg('<rect x="3" y="6" width="18" height="12" rx="2.5" stroke-dasharray="3 2"/><line x1="9" y1="9.5" x2="15" y2="14.5"/><line x1="15" y1="9.5" x2="9" y2="14.5"/>'),
  thruster: svg('<path d="M9 6h6l2 5-1.5 5h-7L7 11l2-5z"/><path d="M10 16l-1 4 3-2 3 2-1-4"/><line x1="12" y1="2.5" x2="12" y2="6"/>'),
  ragdoll: svg('<circle cx="12" cy="5" r="2.5"/><line x1="12" y1="7.5" x2="12" y2="14.5"/><line x1="7" y1="10.5" x2="17" y2="10.5"/><line x1="12" y1="14.5" x2="8.5" y2="21"/><line x1="12" y1="14.5" x2="15.5" y2="21"/>'),
  car: svg('<path d="M4 14l2-5h10l3 5v3H4v-3z"/><circle cx="7.5" cy="17.5" r="2.2"/><circle cx="16.5" cy="17.5" r="2.2"/>'),

  // Tools - Electricity & Circuits
  wire: svg('<circle cx="5" cy="18" r="2.3"/><circle cx="19" cy="6" r="2.3"/><path d="M6.8 16.4C9.5 11.5 14.5 12.5 17.2 7.6"/><polyline points="11.5 9.5 10.2 12.2 12.8 12.2 11.5 14.8"/>'),
  battery: svg('<rect x="3" y="6" width="16" height="12" rx="2"/><line x1="21" y1="10" x2="21" y2="14"/><polyline points="11.5 9 9.5 12.5 12 12.5 10.5 15.5"/>'),
  switch: svg('<circle cx="5.5" cy="15" r="2.2"/><circle cx="18.5" cy="15" r="2.2"/><line x1="7.4" y1="14" x2="17" y2="8"/><line x1="2.5" y1="15" x2="3.3" y2="15"/><line x1="20.7" y1="15" x2="21.5" y2="15"/>'),
  relay: svg('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="12" cy="12" r="4.2"/><polyline points="12 9.5 12 12 14 13.2"/><line x1="1.5" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="22.5" y2="12"/>'),
  electromagnet: svg('<path d="M6 5v7a6 6 0 0 0 12 0V5"/><line x1="4.5" y1="5" x2="7.5" y2="5"/><line x1="16.5" y1="5" x2="19.5" y2="5"/><line x1="6" y1="9" x2="9" y2="9"/><line x1="15" y1="9" x2="18" y2="9"/>'),
  piston: svg('<rect x="2.5" y="7" width="10" height="10" rx="1.5"/><line x1="12.5" y1="12" x2="19" y2="12" stroke-width="2.4"/><line x1="19.5" y1="6.5" x2="19.5" y2="17.5" stroke-width="2.4"/><polyline points="15 9.5 17.5 12 15 14.5"/>'),
  lamp: svg('<circle cx="12" cy="10.5" r="5"/><path d="M9.5 15.5h5v2.2a1.5 1.5 0 0 1-1.5 1.5h-2a1.5 1.5 0 0 1-1.5-1.5v-2.2z"/><line x1="12" y1="2.5" x2="12" y2="3.8"/><line x1="4.5" y1="10.5" x2="5.8" y2="10.5"/><line x1="18.2" y1="10.5" x2="19.5" y2="10.5"/>'),
  meter: svg('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><rect x="5" y="8" width="14" height="6" rx="1" fill="currentColor" fill-opacity="0.16"/><line x1="7.5" y1="11" x2="11" y2="11"/><line x1="13.5" y1="11" x2="16.5" y2="11"/><circle cx="7" cy="16.5" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none"/><circle cx="17" cy="16.5" r="1" fill="currentColor" stroke="none"/>'),
  fan: svg('<rect x="3" y="5" width="7.5" height="14" rx="2"/><line x1="6.75" y1="7.5" x2="6.75" y2="16.5"/><path d="M13 8h6.5a2 2 0 1 0-1.4-3.4"/><path d="M13 12h8"/><path d="M13 16h5.5a2 2 0 1 1-1.4 3.4"/>'),
};
