// Banco de pruebas realista para el detector de bola (node tools/realbench.mjs)
// Genera fotogramas 960x540 RGBA+luma con: red oscura con malla, hierba con
// briznas brillantes, luz desigual, viñeteo, ruido de sensor, zapatillas blancas,
// montón de bolas, palo cromado y estela de desenfoque según la exposición.
import { ShotDetector, toLuma } from '../js/tracker.js';

const W = 960, H = 540;
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

export function makeScene(seed, cond) {
  const r = mulberry(seed);
  const base = new Float32Array(W * H * 3);
  const horizon = H * (0.5 + r() * 0.1);
  const light = cond.light; // 0.4 (oscuro) … 1.3 (sol)
  const gradL = 0.75 + r() * 0.2, gradR = 0.95 + r() * 0.3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    const g = (gradL + (gradR - gradL) * x / W) * (1 - 0.25 * ((x / W - 0.5) ** 2 + (y / H - 0.5) ** 2)) * light;
    let R, G, B;
    if (y < horizon) {
      // red oscura con malla
      const mesh = (x % 14 < 1.5 || y % 14 < 1.5) ? 22 : 0;
      R = 32 + mesh; G = 36 + mesh; B = 38 + mesh;
    } else {
      // hierba con textura y briznas
      const t = Math.sin(x * 0.9 + y * 0.31) * 6 + Math.sin(x * 0.17 - y * 0.5) * 8;
      R = 52 + t * 0.6; G = 98 + t; B = 44 + t * 0.4;
      if (r() < 0.012) { R += 60; G += 70; B += 40; } // brizna brillante
    }
    base[i] = R * g; base[i + 1] = G * g; base[i + 2] = B * g;
  }
  const ball = { x: W * (0.24 + r() * 0.14), y: horizon + (H - horizon) * (0.55 + r() * 0.3), r: cond.ballR };
  const scene = { base, ball, horizon, light, r, cond, pile: { x: W * 0.06, y: ball.y + 10 } };
  return scene;
}

// Dibuja una bola (o su estela) sobre el buffer
function drawBall(buf, x, y, R, light, blurDx = 0, blurDy = 0, alpha = 1) {
  const steps = Math.max(1, Math.ceil(Math.hypot(blurDx, blurDy) / (R * 0.4)));
  const cover = new Float32Array(Math.ceil(R * 2 + Math.abs(blurDx) + 6) * Math.ceil(R * 2 + Math.abs(blurDy) + 6));
  const x0 = Math.floor(Math.min(x, x + blurDx) - R - 2), y0 = Math.floor(Math.min(y, y + blurDy) - R - 2);
  const cw = Math.ceil(R * 2 + Math.abs(blurDx) + 6);
  const ch = Math.ceil(R * 2 + Math.abs(blurDy) + 6);
  const shadeAcc = new Float32Array(cw * ch);
  for (let s = 0; s < steps; s++) {
    const f = steps === 1 ? 0 : s / (steps - 1) - 0.5;
    const cx = x + blurDx * f, cy = y + blurDy * f;
    for (let yy = 0; yy < ch; yy++) for (let xx = 0; xx < cw; xx++) {
      const px = x0 + xx + 0.5, py = y0 + yy + 0.5;
      const d = Math.hypot(px - cx, py - cy);
      const a = Math.max(0, Math.min(1, R + 0.5 - d)); // borde suavizado
      if (a <= 0) continue;
      const shade = 0.62 + 0.38 * Math.max(0, Math.min(1, (cy - py) / R * 0.7 + 0.6)); // luz desde arriba
      cover[yy * cw + xx] += a / steps;
      shadeAcc[yy * cw + xx] += a * shade / steps;
    }
  }
  for (let yy = 0; yy < ch; yy++) for (let xx = 0; xx < cw; xx++) {
    const c = cover[yy * cw + xx] * alpha; if (c <= 0) continue;
    const X = x0 + xx, Y = y0 + yy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const i = (Y * W + X) * 3;
    const sh = shadeAcc[yy * cw + xx] / Math.max(cover[yy * cw + xx], 1e-6);
    const v = 245 * sh * (light > 1.3 ? light : Math.min(1.15, light)); // >1,3: bola sobreexpuesta (se satura)
    buf[i] = buf[i] * (1 - c) + v * c; buf[i + 1] = buf[i + 1] * (1 - c) + v * c; buf[i + 2] = buf[i + 2] * (1 - c) + (v * 0.97) * c;
  }
}
function rect(buf, x0, y0, w, h, rgb, light) {
  for (let y = Math.max(0, y0 | 0); y < Math.min(H, y0 + h); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(W, x0 + w); x++) {
    const i = (y * W + x) * 3; buf[i] = rgb[0] * light; buf[i + 1] = rgb[1] * light; buf[i + 2] = rgb[2] * light;
  }
}

// Renderiza un fotograma: state = { ballPos|null, streak, club, golferPhase }
export function renderFrame(scene, st, t) {
  const { light, r, cond } = scene;
  const buf = Float32Array.from(scene.base);
  const b = scene.ball;
  // sombra de la bola en la hierba
  if (st.ballAtRest !== false) for (let k = 0; k < 3; k++) { /* sombra suave */ }
  // golfista: piernas oscuras y zapatillas blancas junto a la bola
  const gx = b.x + 4, gy = b.y - 6;
  const sway = Math.sin(t * 2) * 3 + (st.golferShift || 0);
  rect(buf, gx - 70 + sway, gy - 200, 40, 170, [30, 30, 38], light);
  rect(buf, gx + 28 + sway, gy - 200, 40, 170, [30, 30, 38], light);
  rect(buf, gx - 78 + sway, gy - 34, 52, 18, [228, 228, 228], light); // zapatilla blanca
  rect(buf, gx + 24 + sway, gy - 34, 52, 18, [228, 228, 228], light);
  // trampas: puntera de zapatilla blanca y redondeada, rama blanca y tee
  if (cond.traps) {
    const R = b.r;
    // puntera: elipse blanca a 3 diámetros de la bola
    for (let y = -R * 1.6; y <= R * 1.6; y++) for (let x = -R * 2.6; x <= R * 2.6; x++) {
      if ((x / (R * 2.6)) ** 2 + (y / (R * 1.6)) ** 2 > 1) continue;
      const X = Math.round(b.x - R * 6 + x + sway), Y = Math.round(b.y - R * 0.6 + y);
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const i = (Y * W + X) * 3; buf[i] = 232 * light; buf[i + 1] = 232 * light; buf[i + 2] = 228 * light;
    }
    // rama clara en diagonal por encima de la bola
    for (let k = 0; k < R * 14; k++) {
      const X = Math.round(b.x + R * 3 + k * 0.8), Y = Math.round(b.y - R * 9 + k * 0.45);
      for (let t2 = -1; t2 <= 1; t2++) { if (X < 0 || Y + t2 < 0 || X >= W || Y + t2 >= H) continue; const i = ((Y + t2) * W + X) * 3; buf[i] = 215 * light; buf[i + 1] = 210 * light; buf[i + 2] = 200 * light; }
    }
    // nudo de la rama (mancha casi redonda)
    drawBall(buf, b.x + R * 9, b.y - R * 5, R * 0.9, light * 0.85);
    // tee blanco bajo la bola
    rect(buf, b.x - R * 0.3, b.y + R * 0.9, R * 0.6, R * 1.4, [235, 235, 235], light);
  }
  // montón de bolas a la izquierda
  for (let k = 0; k < 6; k++) drawBall(buf, scene.pile.x + (k % 3) * b.r * 2.1, scene.pile.y - Math.floor(k / 3) * b.r * 1.8, b.r, light);
  // palo (cabeza cromada brillante)
  if (st.club) {
    // cabeza del palo cromada, desenfocada por su propio movimiento
    const n = Math.max(1, Math.round((st.club.blur || 0) / 4));
    for (let k = 0; k < n; k++) {
      const f = n === 1 ? 0 : k / (n - 1) - 0.5;
      const cx = st.club.x + (st.club.blur || 0) * f;
      const kc = b.r / 8; // la cabeza del palo escala con la distancia (como la bola)
      for (let y = Math.max(0, st.club.y - 6 * kc | 0); y < Math.min(H, st.club.y + 6 * kc); y++) for (let x = Math.max(0, cx - 14 * kc | 0); x < Math.min(W, cx + 14 * kc); x++) {
        const i = (y * W + x) * 3, a = 1 / n * (n === 1 ? 1 : 1.6);
        buf[i] = buf[i] * (1 - a) + 205 * light * a; buf[i + 1] = buf[i + 1] * (1 - a) + 210 * light * a; buf[i + 2] = buf[i + 2] * (1 - a) + 215 * light * a;
      }
    }
  }
  // bola
  if (st.ball) drawBall(buf, st.ball.x, st.ball.y, b.r, light * (cond.ballGain || 1), st.ball.bx || 0, st.ball.by || 0);
  // mano (color piel) moviendo la bola
  if (st.hand) {
    const R = b.r * 3;
    for (let y = -R; y <= R * 0.8; y++) for (let x = -R * 1.3; x <= R * 1.3; x++) {
      if ((x / (R * 1.3)) ** 2 + (y / R) ** 2 > 1) continue;
      const X = Math.round(st.hand.x + x), Y = Math.round(st.hand.y + y);
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const i = (Y * W + X) * 3; buf[i] = 205 * light; buf[i + 1] = 160 * light; buf[i + 2] = 130 * light;
    }
  }
  // exposición automática + ruido
  const ae = 1 + (r() - 0.5) * 0.04;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const sig = cond.noise;
  if (scene.fastNoise) {
    // ruido de una tabla (mismo reparto, ~20 veces más rápido) para las sesiones largas
    const G = (renderFrame._g ||= (() => { const q = mulberry(4242); return Float32Array.from({ length: 1 << 16 }, () => gauss(q)); })());
    let o = (r() * 65536) | 0;
    for (let i = 0, j = 0; i < W * H * 3; i += 3, j += 4) {
      o = (o + 1 + ((i * 2654435761) >>> 28)) & 65535;
      rgba[j] = buf[i] * ae + G[o] * sig; rgba[j + 1] = buf[i + 1] * ae + G[(o + 21911) & 65535] * sig; rgba[j + 2] = buf[i + 2] * ae + G[(o + 40503) & 65535] * sig; rgba[j + 3] = 255;
    }
  } else for (let i = 0, j = 0; i < W * H * 3; i += 3, j += 4) {
    rgba[j] = buf[i] * ae + gauss(r) * sig; rgba[j + 1] = buf[i + 1] * ae + gauss(r) * sig; rgba[j + 2] = buf[i + 2] * ae + gauss(r) * sig; rgba[j + 3] = 255;
  }
  return { w: W, h: H, t, rgba: { data: rgba, width: W, height: H }, luma: toLuma(rgba, W, H) };
}

// Simula un golpe completo y devuelve la lectura
export function simulateShot(seed, cond, speed, vla, opts = {}) {
  const scene = makeScene(seed, cond);
  const det = new ShotDetector({ targetDir: 'right' });
  if (opts.zone) { const R = cond.ballR; det.cfg.hitZone = { x0: scene.ball.x - R * 5, x1: scene.ball.x + R * 5, y0: scene.ball.y - R * 4, y1: scene.ball.y + R * 3 }; det.cfg.expR = R; }
  const fps = cond.fps, dt = 1 / fps;
  const mmPerPx = 21.335 / cond.ballR;
  const pxs = (speed * 1000) / mmPerPx;
  const a = (vla * Math.PI) / 180;
  const tImp = 1.2 + scene.r() * dt;
  const b = scene.ball;
  let locked = false, events = [];
  for (let i = 0; i < Math.round(2.2 * fps); i++) {
    const t = i * dt;
    let st = { ball: { x: b.x, y: b.y }, club: null };
    if (!opts.nudge && t > tImp - 0.05 && t < tImp) st.club = { x: b.x - (tImp - t) * pxs * 0.7 - 10, y: b.y + 4, blur: pxs * 0.7 * cond.exposure };
    if (opts.nudge && t >= tImp) {
      // mano que arrastra la bola despacio (no es un golpe): opts.nudge m/s, en cualquier dirección
      const s = Math.min((t - tImp) * (opts.nudge * 1000) / mmPerPx, b.r * 14);
      const ang = opts.nudgeAng || 0;
      st = { ball: { x: b.x + Math.cos(ang) * s, y: b.y - Math.sin(ang) * s }, club: null, hand: { x: b.x + Math.cos(ang) * s, y: b.y - Math.sin(ang) * s - b.r * 2.2 } };
    } else if (t >= tImp) {
      const s = (t - tImp) * pxs;
      const blur = pxs * cond.exposure;
      st.ball = { x: b.x + Math.cos(a) * s, y: b.y - Math.sin(a) * s, bx: Math.cos(a) * blur, by: -Math.sin(a) * blur };
      if (st.ball.x > W + 40 || st.ball.y < -40) st.ball = null;
      if (t - tImp < 0.08) st.club = { x: b.x + (t - tImp) * pxs * 0.7, y: b.y + 2 - (t - tImp) * pxs * 0.2, blur: pxs * 0.7 * cond.exposure };
    }
    if (opts.shadowAt && Math.abs(t - opts.shadowAt) < 0.15) st.golferShift = 30;
    const f = renderFrame(scene, st, t);
    const res = det.push(f);
    if (res.event === 'locked') locked = true;
    if (res.event) events.push(res.event);
    if (res.event === 'shot' || res.event === 'miss') return { locked, events, shot: res.shot, truth: { speed, vla }, scene };
  }
  return { locked, events, shot: null, truth: { speed, vla }, ball: det.ball || det.cand, scene };
}

// ── Ejecución ──
if (process.argv[1] && process.argv[1].endsWith('realbench.mjs')) {
  const CONDS = {
    sol: { light: 1.25, noise: 3, exposure: 1 / 1500, fps: 60, ballR: 8, traps: !!process.env.TRAPS },
    nublado: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8, traps: !!process.env.TRAPS },
    interior: { light: 0.6, noise: 8, exposure: 1 / 200, fps: 60, ballR: 7, traps: !!process.env.TRAPS },
    oscuro: { light: 0.42, noise: 10, exposure: 1 / 120, fps: 30, ballR: 7 },
    lejos: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 5, traps: !!process.env.TRAPS },
  };
  const shots = [[28, 30], [36, 24], [44, 20], [52, 16], [60, 13]];
  if (process.env.NUDGE) {
    // mover la bola con la mano (armado): NUNCA debe salir un golpe leído
    let bad = 0, n = 0;
    for (const [name, c] of Object.entries(CONDS)) for (const [sp, ang] of [[0.3, 0], [0.8, 0.4], [1.5, 0], [2.5, 0.9], [1.0, -0.3]]) {
      const res = simulateShot(300 + n * 13, c, 40, 20, { nudge: sp, nudgeAng: ang, zone: process.env.ZONE === '1' });
      n++;
      const s2 = res.shot;
      if (s2 && s2.ok) { bad++; console.log(`  ✗ ${name} mano ${sp} m/s → golpe INVENTADO ${s2.ballSpeed.toFixed(1)} m/s ${s2.vla.toFixed(0)}°`); }
      else console.log(`  ✓ ${name} mano ${sp} m/s → ${s2 ? (s2.relocated ? 'recolocada' : 'descartado: ' + s2.reason) : 'sin evento'}`);
    }
    console.log(`golpes inventados: ${bad}/${n}`);
    process.exit(0);
  }
  for (const [name, c] of Object.entries(CONDS)) {
    let lock = 0, ok = 0, errS = [], errA = [], n = 0, fails = {};
    for (let k = 0; k < shots.length; k++) {
      const [sp, v] = shots[k];
      const res = simulateShot(100 + k * 7 + name.length, c, sp, v, { zone: process.env.ZONE === '1' });
      n++;
      if (res.locked) lock++;
      if (res.shot && res.shot.ball && Math.hypot(res.shot.ball.x - res.scene.ball.x, res.shot.ball.y - res.scene.ball.y) > c.ballR * 1.5) fails['fijó otra cosa'] = (fails['fijó otra cosa'] || 0) + 1;
      if (res.shot && res.shot.ok) { ok++; errS.push(Math.abs(res.shot.ballSpeed - sp) / sp * 100); errA.push(Math.abs(res.shot.vla - v)); }
      else { const why = res.shot?.reason || (res.locked ? 'sin impacto' : 'sin bola'); fails[why] = (fails[why] || 0) + 1; }
    }
    const avg = (a) => (a.length ? (a.reduce((s, x) => s + x, 0) / a.length).toFixed(1) : '-');
    console.log(`${name.padEnd(9)} fijada ${lock}/${n}  leídos ${ok}/${n}  error vel ${avg(errS)}%  error ángulo ${avg(errA)}°  fallos ${JSON.stringify(fails)}`);
  }
}
