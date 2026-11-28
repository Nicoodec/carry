// ─────────────────────────────────────────────────────────────
//  CARRY · Motor físico de vuelo, bote y rodada
//  Sistema de coordenadas: x → derecha, y → arriba, z → hacia el objetivo
//  Modelo: gravedad + arrastre(Re, S) + Magnus(S) + viento con perfil
//  logarítmico + decaimiento de spin + densidad del aire real.
//  Bote: modelo de impulso con fricción y spin (Penner/Haake simplificado)
// ─────────────────────────────────────────────────────────────
import { clamp, DEG } from './util.js';

export const BALL = {
  m: 0.04593, // kg
  r: 0.021335, // m
  get A() { return Math.PI * this.r * this.r; },
  get D() { return this.r * 2; },
};
const G = 9.81;
const MU_AIR = 1.81e-5;

// Parámetros aerodinámicos (calibrados contra promedios tipo tour)
export const AERO = {
  cdHigh: 0.2134, // supercrítico (Re alto)
  cdLow: 0.516, // subcrítico (crisis de arrastre)
  reCrit: 6.78e4,
  reWidth: 1.4e4,
  cdS: 0.191, // aumento del arrastre por spin
  clA: 0.446, clP: 0.407, // Cl = clA · S^clP
  clMax: 0.42,
  spinTau: 30, // s (decaimiento exponencial del spin)
};

export function airDensity(tempC = 20, altitudeM = 0, rh = 50) {
  const T = tempC + 273.15;
  const p = 101325 * Math.pow(1 - 2.25577e-5 * altitudeM, 5.25588);
  const es = 6.1078 * Math.pow(10, (7.5 * tempC) / (tempC + 237.3)) * 100; // Pa
  const pv = (rh / 100) * es;
  const pd = p - pv;
  return pd / (287.058 * T) + pv / (461.495 * T);
}

export function aeroCoeffs(vRel, omega, rho) {
  const S = (BALL.r * omega) / Math.max(vRel, 0.5);
  const Re = (rho * vRel * BALL.D) / MU_AIR;
  const k = 1 / (1 + Math.exp((Re - AERO.reCrit) / AERO.reWidth));
  const cd = AERO.cdHigh + (AERO.cdLow - AERO.cdHigh) * k + AERO.cdS * S;
  const cl = Math.min(AERO.clMax, AERO.clA * Math.pow(Math.max(S, 0), AERO.clP));
  return { cd, cl, S, Re };
}

// ── Superficies ──
// e: restitución normal, mu: fricción de impacto, roll: deceleración de rodada (m/s²)
// spd/spin/launch: efecto del lie en el siguiente golpe
export const SURF = {
  tee: { name: 'Tee', e: 0.44, mu: 0.42, roll: 1.75, spd: 1.0, spin: 1.0, color: '#5fa34a' },
  fairway: { name: 'Calle', e: 0.42, mu: 0.42, roll: 1.85, spd: 1.0, spin: 1.0, color: '#5fae46' },
  fringe: { name: 'Antegreen', e: 0.38, mu: 0.45, roll: 1.25, spd: 0.99, spin: 0.95, color: '#4fa046' },
  green: { name: 'Green', e: 0.33, mu: 0.48, roll: 0.58, spd: 1.0, spin: 1.0, color: '#59b84d' },
  first: { name: 'Primer corte', e: 0.32, mu: 0.5, roll: 3.0, spd: 0.97, spin: 0.85, color: '#4f9440' },
  rough: { name: 'Rough', e: 0.24, mu: 0.6, roll: 5.2, spd: 0.9, spin: 0.62, color: '#3f7f34' },
  deep: { name: 'Rough alto', e: 0.12, mu: 0.75, roll: 10.0, spd: 0.74, spin: 0.45, color: '#6f7d3a' },
  bunker: { name: 'Búnker', e: 0.05, mu: 0.92, roll: 22.0, spd: 0.78, spin: 0.7, color: '#e3d3a4' },
  waste: { name: 'Arena natural', e: 0.15, mu: 0.8, roll: 8.0, spd: 0.88, spin: 0.75, color: '#cdb98a' },
  water: { name: 'Agua', e: 0, mu: 1, roll: 999, spd: 0, spin: 0, color: '#2d5f86', hazard: true },
  ob: { name: 'Fuera de límites', e: 0.14, mu: 0.7, roll: 9.0, spd: 0.75, spin: 0.5, color: '#556b35', ob: true },
  path: { name: 'Camino', e: 0.6, mu: 0.3, roll: 1.0, spd: 1.0, spin: 0.9, color: '#a59f92' },
  mat: { name: 'Alfombra', e: 0.42, mu: 0.42, roll: 1.85, spd: 1.0, spin: 1.0, color: '#3e7a3a' },
};

// Mundo plano (campo de prácticas)
export function flatWorld(surf = 'fairway') {
  return {
    height: () => 0,
    normal: () => [0, 1, 0],
    surface: () => surf,
    trees: null,
    hole: null,
    waterLevel: -Infinity,
  };
}

// Convierte datos de lanzamiento → vectores iniciales
// shot: { ballSpeed (m/s), vla (°), hla (°), spin (rpm), spinAxis (°, + = curva a la derecha) }
// aim: ángulo de la línea de objetivo en el plano (rad, 0 = +z, + = hacia +x)
export function launchVectors(shot, aim = 0) {
  const yaw = aim + shot.hla * DEG;
  const pitch = shot.vla * DEG;
  const v = [
    shot.ballSpeed * Math.cos(pitch) * Math.sin(yaw),
    shot.ballSpeed * Math.sin(pitch),
    shot.ballSpeed * Math.cos(pitch) * Math.cos(yaw),
  ];
  // eje de backspin = -derecha; se inclina hacia +y con spinAxis
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const a = (shot.spinAxis || 0) * DEG;
  const w = (shot.spin * 2 * Math.PI) / 60;
  const axis = [-right[0] * Math.cos(a), Math.sin(a), -right[2] * Math.cos(a)];
  return { v, omega: [axis[0] * w, axis[1] * w, axis[2] * w] };
}

function windAt(y, env) {
  if (!env || !env.windSpeed) return [0, 0, 0];
  const z0 = 0.03;
  const f = Math.log(Math.max(y, 0.15) / z0) / Math.log(10 / z0);
  const s = env.windSpeed * clamp(f, 0.15, 1.35);
  // windDir: dirección HACIA la que sopla, en rad del mundo (0 = +z)
  return [Math.sin(env.windDir) * s, 0, Math.cos(env.windDir) * s];
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.sqrt(dot(a, a));

function accel(p, v, omega, env, rho) {
  const w = windAt(p[1], env);
  const vr = [v[0] - w[0], v[1] - w[1], v[2] - w[2]];
  const sp = len(vr) || 1e-6;
  const om = len(omega);
  const { cd, cl } = aeroCoeffs(sp, om, rho);
  const k = (0.5 * rho * BALL.A) / BALL.m;
  // arrastre
  let ax = -k * cd * sp * vr[0], ay = -k * cd * sp * vr[1], az = -k * cd * sp * vr[2];
  // Magnus: dirección ω̂ × v̂
  if (om > 1e-3) {
    const c = cross(omega, vr);
    const cl2 = len(c) || 1e-9;
    const m = (k * cl * sp * sp) / cl2;
    ax += c[0] * m; ay += c[1] * m; az += c[2] * m;
  }
  ay -= G;
  return [ax, ay, az];
}

// Integrador RK4 de vuelo libre hasta tocar el terreno
function flyRK4(p, v, omega0, env, rho, world, t0, rec, opts) {
  const dt = opts.dt || 0.004;
  let t = t0;
  let pos = p.slice(), vel = v.slice();
  let apex = pos[1], apexPos = pos.slice();
  let lastRec = t0 - 1;
  const tau = AERO.spinTau;
  let treeHit = null;
  for (let i = 0; i < 20000; i++) {
    const decay = Math.exp(-(t - t0) / tau);
    const om = [omega0[0] * decay, omega0[1] * decay, omega0[2] * decay];
    const a1 = accel(pos, vel, om, env, rho);
    const p2 = [pos[0] + vel[0] * dt / 2, pos[1] + vel[1] * dt / 2, pos[2] + vel[2] * dt / 2];
    const v2 = [vel[0] + a1[0] * dt / 2, vel[1] + a1[1] * dt / 2, vel[2] + a1[2] * dt / 2];
    const a2 = accel(p2, v2, om, env, rho);
    const v3 = [vel[0] + a2[0] * dt / 2, vel[1] + a2[1] * dt / 2, vel[2] + a2[2] * dt / 2];
    const p3 = [pos[0] + v2[0] * dt / 2, pos[1] + v2[1] * dt / 2, pos[2] + v2[2] * dt / 2];
    const a3 = accel(p3, v3, om, env, rho);
    const v4 = [vel[0] + a3[0] * dt, vel[1] + a3[1] * dt, vel[2] + a3[2] * dt];
    const p4 = [pos[0] + v3[0] * dt, pos[1] + v3[1] * dt, pos[2] + v3[2] * dt];
    const a4 = accel(p4, v4, om, env, rho);
    const np = [
      pos[0] + (dt / 6) * (vel[0] + 2 * v2[0] + 2 * v3[0] + v4[0]),
      pos[1] + (dt / 6) * (vel[1] + 2 * v2[1] + 2 * v3[1] + v4[1]),
      pos[2] + (dt / 6) * (vel[2] + 2 * v2[2] + 2 * v3[2] + v4[2]),
    ];
    const nv = [
      vel[0] + (dt / 6) * (a1[0] + 2 * a2[0] + 2 * a3[0] + a4[0]),
      vel[1] + (dt / 6) * (a1[1] + 2 * a2[1] + 2 * a3[1] + a4[1]),
      vel[2] + (dt / 6) * (a1[2] + 2 * a2[2] + 2 * a3[2] + a4[2]),
    ];
    t += dt;
    // Árboles
    if (world.treeAt && !treeHit) {
      const tr = world.treeAt(np[0], np[1], np[2]);
      if (tr) {
        treeHit = tr;
        const sp = len(nv);
        if (tr.part === 'trunk') {
          // rebote en tronco: invierte componente radial
          const dx = np[0] - tr.x, dz = np[2] - tr.z, dl = Math.hypot(dx, dz) || 1;
          const nx = dx / dl, nz = dz / dl;
          const vn = nv[0] * nx + nv[2] * nz;
          if (vn < 0) { nv[0] -= 1.6 * vn * nx; nv[2] -= 1.6 * vn * nz; }
          nv[0] *= 0.55; nv[1] *= 0.55; nv[2] *= 0.55;
        } else {
          // ramas: pierde mucha velocidad y se desvía
          const keep = 0.18 + Math.random() * 0.22;
          const rnd = () => (Math.random() - 0.5) * sp * 0.35;
          nv[0] = nv[0] * keep + rnd(); nv[1] = nv[1] * keep * 0.4 + rnd() * 0.5; nv[2] = nv[2] * keep + rnd();
          omega0 = [omega0[0] * 0.2, omega0[1] * 0.2, omega0[2] * 0.2];
        }
        rec.push({ t, x: np[0], y: np[1], z: np[2], ev: 'tree' });
      }
    }
    if (np[1] > apex) { apex = np[1]; apexPos = np.slice(); }
    // agua
    const gh = world.height(np[0], np[2]);
    const wl = world.waterLevel;
    const groundY = gh + BALL.r;
    if (np[1] <= groundY || (wl > -Infinity && np[1] <= wl && world.surface(np[0], np[2]) === 'water')) {
      // interpolación del punto de impacto
      const prevH = pos[1] - (world.height(pos[0], pos[2]) + BALL.r);
      const curH = np[1] - groundY;
      const f = prevH / Math.max(prevH - curH, 1e-6);
      const ip = [pos[0] + (np[0] - pos[0]) * f, pos[1] + (np[1] - pos[1]) * f, pos[2] + (np[2] - pos[2]) * f];
      const it = t - dt + dt * f;
      rec.push({ t: it, x: ip[0], y: ip[1], z: ip[2] });
      const decayEnd = Math.exp(-(it - t0) / tau);
      return {
        p: ip, v: nv, omega: [omega0[0] * decayEnd, omega0[1] * decayEnd, omega0[2] * decayEnd],
        t: it, apex, apexPos, treeHit,
      };
    }
    pos = np; vel = nv;
    if (t - lastRec >= (opts.recDt || 1 / 60)) { rec.push({ t, x: pos[0], y: pos[1], z: pos[2] }); lastRec = t; }
    if (t - t0 > 30) break;
  }
  return { p: pos, v: vel, omega: omega0, t, apex, apexPos, treeHit };
}

// Bote con impulso (fricción + spin)
// Dureza del terreno para el cráter de impacto (modelo de Penner)
const CRATER = { green: 1.0, fringe: 0.85, fairway: 0.5, tee: 0.5, first: 0.9, rough: 1.15, deep: 1.3, ob: 1.1, waste: 0.9, bunker: 1.4, path: 0.05, mat: 0.6 };
export const GROUND = { firmness: 1.0 }; // 0.7 blando · 1 normal · 1.3 firme

function bounce(v, omega, n0, surf) {
  const S = SURF[surf] || SURF.fairway;
  // El impacto crea un pequeño cráter: la normal efectiva se inclina hacia la bola
  let n = n0;
  {
    const vn0 = dot(v, n0);
    const vt0 = [v[0] - n0[0] * vn0, v[1] - n0[1] * vn0, v[2] - n0[2] * vn0];
    const vtl = len(vt0);
    const sp = len(v);
    const theta = Math.atan2(-vn0, vtl) / DEG; // ángulo de caída
    const crat = (CRATER[surf] ?? 0.8) / GROUND.firmness;
    const thc = clamp(15.4 * (sp / 18.6) * (theta / 44) * crat, 0, 32) * DEG;
    if (vtl > 1e-4 && thc > 0) {
      const tdir = [vt0[0] / vtl, vt0[1] / vtl, vt0[2] / vtl];
      // rota n hacia −tdir
      const c = Math.cos(thc), s = Math.sin(thc);
      n = [n0[0] * c - tdir[0] * s, n0[1] * c - tdir[1] * s, n0[2] * c - tdir[2] * s];
    }
  }
  const vn = dot(v, n);
  const vnv = [n[0] * vn, n[1] * vn, n[2] * vn];
  const vt = [v[0] - vnv[0], v[1] - vnv[1], v[2] - vnv[2]];
  const vnAbs = Math.abs(vn);
  // restitución dependiente de la velocidad normal (más blando a mayor impacto)
  // Penner: e = 0.51 − 0.0375 v + 0.000903 v² (v<20), 0.12 por encima; escalado por superficie
  const ep = vnAbs < 20 ? 0.51 - 0.0375 * vnAbs + 0.000903 * vnAbs * vnAbs : 0.12;
  let e = clamp(ep * (S.e / 0.33) * GROUND.firmness, 0.02, 0.75);
  // velocidad del punto de contacto u = vt + ω × (−r n)
  const rc = [-n[0] * BALL.r, -n[1] * BALL.r, -n[2] * BALL.r];
  const wxr = cross(omega, rc);
  const u = [vt[0] + wxr[0], vt[1] + wxr[1], vt[2] + wxr[2]];
  const ul = len(u);
  let dvt = [0, 0, 0];
  if (ul > 1e-6) {
    // El impacto en hierba deforma: fricción efectiva crece con el ángulo de caída
    const mu = S.mu * (1 + 0.25 * clamp(vnAbs / 15, 0, 1));
    const jt = Math.min(mu * (1 + e) * vnAbs, (2 / 7) * ul);
    dvt = [-u[0] / ul * jt, -u[1] / ul * jt, -u[2] / ul * jt];
  }
  const nvt = [vt[0] + dvt[0], vt[1] + dvt[1], vt[2] + dvt[2]];
  // Hierba frena componente tangencial (pérdida adicional por deformación)
  const grassLoss = surf === 'green' ? 0.94 : surf === 'bunker' ? 0.3 : surf === 'rough' || surf === 'deep' ? 0.72 : 0.9;
  const newV = [
    nvt[0] * grassLoss - n[0] * vn * e,
    nvt[1] * grassLoss - n[1] * vn * e,
    nvt[2] * grassLoss - n[2] * vn * e,
  ];
  // Δω = −(5/(2r)) (n × Δv)
  const nxdv = cross(n, dvt);
  const k = 5 / (2 * BALL.r);
  const newW = [omega[0] - k * nxdv[0], omega[1] - k * nxdv[1], omega[2] - k * nxdv[2]];
  // la hierba también absorbe spin
  const wl = surf === 'green' ? 0.8 : 0.6;
  return { v: newV, omega: [newW[0] * wl, newW[1] * wl, newW[2] * wl] };
}

// Rodada sobre terreno con pendientes + captura en el hoyo
function roll(p, v, world, t0, rec, opts) {
  const dt = 0.008;
  let pos = p.slice(), vel = v.slice();
  let t = t0;
  let lastRec = t0;
  let holed = false;
  let lipOut = false;
  for (let i = 0; i < 12000; i++) {
    const surf = world.surface(pos[0], pos[2]);
    if (surf === 'water') return { p: pos, t, surf, water: true, holed };
    const S = SURF[surf] || SURF.fairway;
    const n = world.normal(pos[0], pos[2]);
    // gravedad tangente
    const gt = [-G * n[0] * n[1], -G * (n[1] * n[1] - 1), -G * n[2] * n[1]];
    // ajustar para que sea g − (g·n)n
    const gdn = -G * n[1];
    const gTan = [0 - gdn * n[0], -G - gdn * n[1], 0 - gdn * n[2]];
    const sp = Math.hypot(vel[0], vel[1], vel[2]);
    let rollDec = S.roll;
    if (surf === 'green' && opts.stimp) rollDec = 0.58 * (10.5 / opts.stimp);
    // resistencia algo mayor a alta velocidad (hierba)
    rollDec *= 1 + 0.02 * sp;
    const gtl = len(gTan);
    if (sp < 0.02) {
      // ¿la pendiente supera la fricción estática?
      if (gtl < rollDec * 1.15) {
        rec.push({ t, x: pos[0], y: pos[1], z: pos[2] });
        return { p: pos, t, surf, holed };
      }
    }
    const dir = sp > 1e-4 ? [vel[0] / sp, vel[1] / sp, vel[2] / sp] : [0, 0, 0];
    vel = [
      vel[0] + (gTan[0] - dir[0] * rollDec) * dt,
      vel[1] + (gTan[1] - dir[1] * rollDec) * dt,
      vel[2] + (gTan[2] - dir[2] * rollDec) * dt,
    ];
    // evitar que la fricción invierta la dirección
    const nsp = Math.hypot(vel[0], vel[1], vel[2]);
    if (sp > 0.02 && dot(vel, dir) < 0 && gtl < rollDec) vel = [0, 0, 0];
    void nsp; void gt;
    pos = [pos[0] + vel[0] * dt, 0, pos[2] + vel[2] * dt];
    pos[1] = world.height(pos[0], pos[2]) + BALL.r;
    t += dt;
    // Hoyo: radio 54 mm; velocidad de captura máx ~1.6 m/s en el centro
    if (world.hole) {
      const dx = pos[0] - world.hole.x, dz = pos[2] - world.hole.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.054) {
        const hs = Math.hypot(vel[0], vel[2]);
        const offset = d / 0.054;
        const capture = 1.63 * Math.sqrt(Math.max(0, 1 - offset * offset * 0.9)) + 0.12;
        if (hs < capture) {
          holed = true;
          rec.push({ t, x: world.hole.x, y: pos[1] - 0.05, z: world.hole.z, ev: 'holed' });
          return { p: [world.hole.x, pos[1] - 0.08, world.hole.z], t, surf: 'green', holed };
        } else if (!lipOut && hs < capture * 1.5) {
          // lip-out: desvía la bola
          lipOut = true;
          const ang = (Math.random() - 0.5) * 1.2;
          const c = Math.cos(ang), s = Math.sin(ang);
          vel = [vel[0] * c - vel[2] * s, vel[1], vel[0] * s + vel[2] * c].map((x) => x * 0.6);
        }
      }
    }
    if (t - lastRec >= (opts.recDt || 1 / 60)) { rec.push({ t, x: pos[0], y: pos[1], z: pos[2] }); lastRec = t; }
    if (t - t0 > 60) break;
  }
  return { p: pos, t, surf: world.surface(pos[0], pos[2]), holed, lipOut };
}

// ── Simulación completa ──
// start: [x,y,z] posición de la bola; aim: rad
export function simulateShot(shot, env = {}, world = flatWorld(), start = [0, 0, 0], aim = 0, opts = {}) {
  const rho = env.rho || airDensity(env.tempC ?? 20, env.altitude ?? 0, env.humidity ?? 50);
  const rec = [];
  const p0 = [start[0], world.height(start[0], start[2]) + BALL.r, start[2]];
  rec.push({ t: 0, x: p0[0], y: p0[1], z: p0[2] });
  const { v, omega } = launchVectors(shot, aim);

  // Putt / golpe rodado (vla muy bajo): directamente a rodar
  if (shot.vla < 1.5 && shot.ballSpeed < 15) {
    const r = roll(p0, v.map((x, i) => (i === 1 ? 0 : x)), world, 0, rec, opts);
    return finalize(rec, p0, aim, shot, {
      carryPos: p0, apex: p0[1], landAngle: 0, hangTime: 0, final: r,
    }, world);
  }

  const flight = flyRK4(p0, v, omega, env, rho, world, 0, rec, opts);
  const carryPos = flight.p.slice();
  const hangTime = flight.t;
  const vh = Math.hypot(flight.v[0], flight.v[2]);
  const landAngle = Math.atan2(-flight.v[1], vh) / DEG;
  const landSpeed = len(flight.v);
  const firstSurf = world.surface(carryPos[0], carryPos[2]);
  let state = { p: flight.p, v: flight.v, omega: flight.omega, t: flight.t };
  let final = null;
  let bounces = 0;
  if (firstSurf === 'water') {
    final = { p: carryPos, t: flight.t, surf: 'water', water: true };
  } else {
    // botes sucesivos
    while (bounces < 8) {
      const surf = world.surface(state.p[0], state.p[2]);
      if (surf === 'water') { final = { p: state.p, t: state.t, surf, water: true }; break; }
      const n = world.normal(state.p[0], state.p[2]);
      const b = bounce(state.v, state.omega, n, surf);
      bounces++;
      const vn = dot(b.v, n);
      if (vn < 1.1 || surf === 'bunker') {
        // pasa a rodar: proyecta velocidad al plano
        const vt = [b.v[0] - n[0] * vn, b.v[1] - n[1] * vn, b.v[2] - n[2] * vn];
        if (surf === 'bunker') { vt[0] *= 0.15; vt[1] *= 0.15; vt[2] *= 0.15; }
        final = roll(state.p, vt, world, state.t, rec, opts);
        break;
      }
      // nuevo vuelo corto
      const p = [state.p[0] + n[0] * 0.002, state.p[1] + n[1] * 0.002, state.p[2] + n[2] * 0.002];
      const f2 = flyRK4(p, b.v, b.omega, env, rho, world, state.t, rec, { ...opts, dt: 0.004 });
      state = { p: f2.p, v: f2.v, omega: f2.omega, t: f2.t };
    }
    if (!final) final = roll(state.p, [state.v[0], 0, state.v[2]], world, state.t, rec, opts);
  }
  return finalize(rec, p0, aim, shot, {
    carryPos, apex: flight.apex - p0[1], apexPos: flight.apexPos, landAngle, landSpeed, hangTime, final, bounces, treeHit: flight.treeHit,
  }, world);
}

function finalize(rec, p0, aim, shot, f, world) {
  // ejes relativos a la línea de objetivo
  const fx = Math.sin(aim), fz = Math.cos(aim);
  const rx = Math.cos(aim), rz = -Math.sin(aim);
  const rel = (p) => {
    const dx = p[0] - p0[0], dz = p[2] - p0[2];
    return { fwd: dx * fx + dz * fz, side: dx * rx + dz * rz };
  };
  const c = rel(f.carryPos);
  const tot = rel(f.final.p);
  // curva: desviación respecto a la línea de salida
  const yaw = shot.hla * DEG;
  const launchSideAtCarry = Math.tan(yaw) * c.fwd;
  return {
    path: rec,
    start: p0,
    carry: Math.hypot(c.fwd, c.side) * Math.sign(c.fwd || 1),
    carryFwd: c.fwd,
    carrySide: c.side,
    total: Math.hypot(tot.fwd, tot.side) * Math.sign(tot.fwd || 1),
    totalFwd: tot.fwd,
    totalSide: tot.side,
    curve: c.side - launchSideAtCarry,
    height: f.apex,
    apexPos: f.apexPos,
    landAngle: f.landAngle,
    landSpeed: f.landSpeed,
    hangTime: f.hangTime,
    carryPos: f.carryPos,
    finalPos: f.final.p,
    finalSurf: f.final.surf || (world.surface(f.final.p[0], f.final.p[2])),
    water: !!f.final.water,
    holed: !!f.final.holed,
    lipOut: !!f.final.lipOut,
    duration: f.final.t,
    bounces: f.bounces || 0,
    treeHit: f.treeHit || null,
  };
}

// Interpola la posición de la bola en el tiempo t dentro de path
export function samplePath(path, t) {
  if (t <= path[0].t) return path[0];
  const last = path[path.length - 1];
  if (t >= last.t) return last;
  let lo = 0, hi = path.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path[m].t <= t) lo = m; else hi = m; }
  const a = path[lo], b = path[hi];
  const f = (t - a.t) / Math.max(b.t - a.t, 1e-6);
  return { t, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, i: lo };
}

// Velocidad necesaria para que un putt ruede `dist` metros en llano
export function puttSpeedFor(dist, stimp = 10.5) {
  const a = 0.58 * (10.5 / stimp);
  // con el término 1+0.02·v aprox
  let v = Math.sqrt(2 * a * dist);
  for (let i = 0; i < 4; i++) v = Math.sqrt(2 * a * (1 + 0.01 * v) * dist);
  return v;
}
