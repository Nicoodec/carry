// ─────────────────────────────────────────────────────────────
//  CARRY · Palos, modelo de impacto (D-plane) y estimación de spin
// ─────────────────────────────────────────────────────────────
import { clamp, DEG, gauss } from './util.js';
import { simulateShot, flatWorld, SURF } from './physics.js';

const MPH = 0.44704;

// Referencias tipo tour (velocidades en mph para legibilidad)
// cs: club speed · bs: ball speed · vla · spin · aoa: attack angle · lf: factor de lanzamiento (dyn loft → VLA)
const TOUR = [
  { id: 'DR', name: 'Driver', loft: 10.5, cs: 113, bs: 167, vla: 10.9, spin: 2686, aoa: -1.3, lf: 0.86, hf: 0.85, kind: 'wood' },
  { id: '3W', name: 'Madera 3', loft: 15, cs: 107, bs: 158, vla: 9.2, spin: 3655, aoa: -2.9, lf: 0.82, hf: 0.83, kind: 'wood' },
  { id: '5W', name: 'Madera 5', loft: 18, cs: 103, bs: 152, vla: 9.4, spin: 4350, aoa: -3.3, lf: 0.8, hf: 0.8, kind: 'wood' },
  { id: 'HY', name: 'Híbrido', loft: 21, cs: 100, bs: 146, vla: 10.2, spin: 4437, aoa: -3.5, lf: 0.79, hf: 0.78, kind: 'hybrid' },
  { id: '4I', name: 'Hierro 4', loft: 21, cs: 96, bs: 137, vla: 11.0, spin: 4836, aoa: -3.4, lf: 0.78, hf: 0.76, kind: 'iron' },
  { id: '5I', name: 'Hierro 5', loft: 24, cs: 94, bs: 132, vla: 12.1, spin: 5361, aoa: -3.7, lf: 0.78, hf: 0.76, kind: 'iron' },
  { id: '6I', name: 'Hierro 6', loft: 27, cs: 92, bs: 127, vla: 14.1, spin: 6231, aoa: -4.1, lf: 0.78, hf: 0.75, kind: 'iron' },
  { id: '7I', name: 'Hierro 7', loft: 31, cs: 90, bs: 120, vla: 16.3, spin: 7097, aoa: -4.3, lf: 0.78, hf: 0.75, kind: 'iron' },
  { id: '8I', name: 'Hierro 8', loft: 35, cs: 87, bs: 115, vla: 18.1, spin: 7998, aoa: -4.5, lf: 0.77, hf: 0.74, kind: 'iron' },
  { id: '9I', name: 'Hierro 9', loft: 39, cs: 85, bs: 109, vla: 20.4, spin: 8647, aoa: -4.7, lf: 0.77, hf: 0.73, kind: 'iron' },
  { id: 'PW', name: 'Pitching', loft: 44, cs: 83, bs: 102, vla: 24.2, spin: 9304, aoa: -5.0, lf: 0.76, hf: 0.72, kind: 'wedge' },
  { id: 'GW', name: 'Gap 50°', loft: 50, cs: 80, bs: 94, vla: 27.5, spin: 9700, aoa: -5.0, lf: 0.75, hf: 0.71, kind: 'wedge' },
  { id: 'SW', name: 'Sand 56°', loft: 56, cs: 77, bs: 86, vla: 31.0, spin: 9900, aoa: -5.2, lf: 0.74, hf: 0.7, kind: 'wedge' },
  { id: 'LW', name: 'Lob 60°', loft: 60, cs: 74, bs: 79, vla: 33.5, spin: 10100, aoa: -5.2, lf: 0.73, hf: 0.7, kind: 'wedge' },
  { id: 'PT', name: 'Putter', loft: 3, cs: 0, bs: 0, vla: 2, spin: 0, aoa: 0, lf: 0.9, hf: 0.9, kind: 'putter' },
];

// Calcula constantes de spin por palo (spin = k · BS_mph · sin(spinLoft))
for (const c of TOUR) {
  if (c.kind === 'putter') continue;
  c.smash = c.bs / c.cs;
  c.dynLoft = (c.vla - c.aoa * (1 - c.lf)) / c.lf;
  c.spinLoft = c.dynLoft - c.aoa;
  c.k = c.spin / (c.bs * Math.sin(c.spinLoft * DEG));
}

export const CLUB_IDS = TOUR.map((c) => c.id);
export function clubById(id) { return TOUR.find((c) => c.id === id) || TOUR[7]; }

// ── Perfil del jugador ──
// driverMph: velocidad de palo con driver. skill: 0 (principiante) … 1 (tour)
export function playerClubs(profile) {
  const ratio = (profile.driverMph || 95) / 113;
  return TOUR.map((c) => {
    if (c.kind === 'putter') return { ...c };
    // los amateurs pierden algo menos de velocidad relativa en los hierros cortos
    const rr = ratio + (1 - ratio) * (c.kind === 'wedge' ? 0.18 : c.kind === 'iron' ? 0.1 : 0);
    const cs = c.cs * rr;
    // los amateurs suelen tener smash algo menor y AoA más negativo con hierros
    const sk = profile.skill ?? 0.5;
    const smash = c.smash * (0.955 + 0.045 * sk);
    const aoa = c.kind === 'wood' && c.id === 'DR' ? (profile.driverAoA ?? -1) : c.aoa * (1.05 - 0.05 * sk);
    return { ...c, cs, smash, aoa, bag: profile.bag ? profile.bag.includes(c.id) : true };
  });
}

// ── Modelo de impacto (D-plane simplificado) ──
// imp: { cs (m/s), face (°), path (°), aoa (°), dynLoft (°), strikeH (−1 talón … +1 punta), strikeV (−1 abajo … +1 arriba), lie }
export function impactToBall(club, imp) {
  const csMph = imp.cs / MPH;
  const spinLoft = imp.dynLoft - imp.aoa;
  const sh = imp.strikeH || 0, sv = imp.strikeV || 0;
  // eficiencia: pérdida por golpe descentrado y por spin loft fuera de lo óptimo
  const off = sh * sh * 0.07 + sv * sv * 0.05;
  const slEff = 1 - clamp(Math.abs(spinLoft - club.spinLoft) * 0.0022, 0, 0.08);
  let smash = club.smash * (1 - off) * slEff;
  const lie = SURF[imp.lie || 'fairway'] || SURF.fairway;
  let bsMph = csMph * smash * (lie.spd ?? 1);
  // VLA
  let vla = imp.dynLoft * club.lf + imp.aoa * (1 - club.lf);
  // golpes altos en la cara con madera → más alto y menos spin
  if (club.kind === 'wood') vla += sv * 1.6;
  // HLA: dominada por la cara
  const hla = imp.face * club.hf + imp.path * (1 - club.hf);
  // Spin
  let spin = club.k * bsMph * Math.sin(Math.max(spinLoft, 1) * DEG);
  if (club.kind === 'wood') spin *= 1 - sv * 0.18; // bajo en la cara → más spin
  spin *= lie.spin ?? 1;
  if (imp.lie === 'bunker' && club.kind === 'wedge') spin *= 1.25; // golpe de arena explosivo
  // Eje de spin: cara respecto al path + efecto engranaje en maderas
  const ftp = imp.face - imp.path;
  let axis = (ftp * 35) / Math.max(spinLoft, 5);
  if (club.kind === 'wood' || club.kind === 'hybrid') axis += -sh * 7; // punta → draw
  axis = clamp(axis, -45, 45);
  return {
    club: club.id,
    clubSpeed: imp.cs,
    ballSpeed: bsMph * MPH,
    smash: (bsMph / csMph) || 0,
    vla, hla,
    spin: clamp(spin, 300, 13000),
    spinAxis: axis,
    attack: imp.aoa,
    path: imp.path,
    face: imp.face,
    faceToPath: ftp,
    dynLoft: imp.dynLoft,
    spinLoft,
    strikeH: sh, strikeV: sv,
    estimated: false,
  };
}

// Golpe "de referencia" del jugador para cada palo
export function stockImpact(club, power = 1) {
  const p = clamp(power, 0.1, 1.15);
  return {
    cs: club.cs * MPH * (0.55 + 0.45 * p) * (p > 1 ? 1 : 1),
    face: 0, path: 0, aoa: club.aoa,
    // golpe a menos potencia: algo más de loft relativo
    dynLoft: club.dynLoft * (1 + (1 - p) * 0.1),
    strikeH: 0, strikeV: 0,
  };
}

// Tabla de distancias (carry/total en llano) por palo para el perfil
export function gappingTable(clubs, env = {}) {
  const W = flatWorld('fairway');
  return clubs.filter((c) => c.kind !== 'putter').map((c) => {
    const b = impactToBall(c, { ...stockImpact(c, 1), lie: 'fairway' });
    const r = simulateShot(b, env, W);
    return { id: c.id, name: c.name, carry: r.carry, total: r.total, height: r.height, ball: b };
  });
}

// ── Estimación desde medición por cámara ──
// Se mide ballSpeed y VLA (y HLA si se puede). El spin se estima por el palo.
export function estimateFromMeasurement(club, m) {
  const bsMph = m.ballSpeed / MPH;
  const aoa = m.attack ?? club.aoa;
  const dynLoft = (m.vla - aoa * (1 - club.lf)) / club.lf;
  const spinLoft = dynLoft - aoa;
  let spin = club.k * bsMph * Math.sin(clamp(spinLoft, 2, 70) * DEG);
  // rendimiento relativo: si la velocidad está muy por debajo del palo, probable golpe fino/top
  const ratio = m.ballSpeed / (club.cs * club.smash * MPH);
  if (ratio < 0.7 && club.kind !== 'wedge') spin *= 0.85;
  const cs = m.ballSpeed / (club.smash * 0.985);
  const hla = m.hla || 0;
  // con HLA y curva estimada (opcional), eje desde la forma declarada
  const axis = m.spinAxis ?? 0;
  return {
    club: club.id,
    ballSpeed: m.ballSpeed,
    vla: m.vla,
    hla,
    spin: clamp(spin, 500, 12500),
    spinAxis: axis,
    clubSpeed: cs,
    smash: m.ballSpeed / cs,
    attack: aoa,
    dynLoft,
    spinLoft,
    path: 0, face: hla, faceToPath: 0,
    estimated: true,
    confidence: m.confidence ?? 0.7,
  };
}

// ── Swing virtual: convierte un gesto en un impacto ──
// g: { power 0..1.2, tempo 0..1 (1 = ideal), dev (−1..1 desviación lateral del gesto), curve (−1..1) }
export function swingToImpact(club, g, profile, lie) {
  const sk = clamp(profile.skill ?? 0.5, 0, 1);
  const disp = 1.6 - sk * 1.2; // dispersión base
  const power = clamp(g.power, 0.05, 1.2);
  const over = Math.max(0, power - 1);
  const tempoErr = 1 - clamp(g.tempo ?? 1, 0, 1);
  let cs = club.cs * MPH * (0.42 + 0.58 * Math.min(power, 1)) * (1 + over * 0.25);
  cs *= 1 + gauss() * 0.012 * disp;
  const face = (g.dev || 0) * 6 + gauss() * 1.6 * disp + tempoErr * gauss() * 3 + over * gauss() * 5;
  const path = (g.curve || 0) * -5 + gauss() * 2.0 * disp + face * 0.15;
  const aoa = club.aoa + gauss() * 1.2 * disp;
  const dynLoft = club.dynLoft * (1 + (1 - Math.min(power, 1)) * 0.08) + gauss() * 1.4 * disp + over * 1.5;
  const strikeH = clamp(gauss() * 0.35 * disp + tempoErr * gauss() * 0.4, -1, 1);
  const strikeV = clamp(gauss() * 0.3 * disp, -1, 1);
  // Mishit grave (top / fat) ocasional en principiantes
  let topped = false, fat = false;
  const mis = Math.random();
  if (mis < (1 - sk) * 0.05 + tempoErr * 0.08) {
    if (Math.random() < 0.5) topped = true; else fat = true;
  }
  const imp = { cs, face, path, aoa, dynLoft, strikeH, strikeV, lie };
  const b = impactToBall(club, imp);
  if (topped) { b.vla = 2 + Math.random() * 4; b.ballSpeed *= 0.55; b.spin *= 0.3; b.mishit = 'Top'; }
  if (fat) { b.ballSpeed *= 0.6; b.spin *= 0.8; b.vla *= 1.15; b.mishit = 'Pesado'; }
  return b;
}

// Putt: velocidad para distancia + error
export function puttImpact(speed, aimDev, profile) {
  const sk = clamp(profile.skill ?? 0.5, 0, 1);
  const sp = speed * (1 + gauss() * (0.05 - sk * 0.03));
  const dir = aimDev + gauss() * (0.9 - sk * 0.5);
  return { club: 'PT', ballSpeed: sp, vla: 0.5, hla: dir, spin: 0, spinAxis: 0, clubSpeed: sp / 1.6, smash: 1.6, estimated: false };
}
