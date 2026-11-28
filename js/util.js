// ─────────────────────────────────────────────────────────────
//  CARRY · utilidades compartidas
// ─────────────────────────────────────────────────────────────

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

// ── RNG determinista (mulberry32) ──
export function rng(seed) {
  let a = (typeof seed === 'string' ? hashStr(seed) : seed) >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(a + (b - a + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.sign = () => (f() < 0.5 ? -1 : 1);
  f.gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = f();
    while (v === 0) v = f();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return f;
}
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
export function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ── Ruido 2D (value-noise suavizado + fBm) ──
export function makeNoise(seed) {
  const r = rng(seed);
  const P = new Uint8Array(512);
  const G = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; G[i] = r() * 2 - 1; }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const t = P[i]; P[i] = P[j]; P[j] = t;
  }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  // Gradiente 2D (Perlin clásico con 8 direcciones)
  const GX = [1, -1, 1, -1, 1.41, -1.41, 0, 0];
  const GY = [1, 1, -1, -1, 0, 0, 1.41, -1.41];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function perlin(x, y) {
    const X = Math.floor(x), Y = Math.floor(y);
    const xf = x - X, yf = y - Y;
    const xi = X & 255, yi = Y & 255;
    const g = (h, dx, dy) => { const k = h & 7; return GX[k] * dx + GY[k] * dy; };
    const aa = P[P[xi] + yi], ab = P[P[xi] + yi + 1];
    const ba = P[P[xi + 1] + yi], bb = P[P[xi + 1] + yi + 1];
    const u = fade(xf), v = fade(yf);
    const x1 = lerp(g(aa, xf, yf), g(ba, xf - 1, yf), u);
    const x2 = lerp(g(ab, xf, yf - 1), g(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v) * 0.7071;
  }
  function fbm(x, y, oct = 4, lac = 2, gain = 0.5) {
    let a = 1, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * perlin(x * f, y * f);
      n += a; a *= gain; f *= lac;
    }
    return s / n;
  }
  function ridged(x, y, oct = 4) {
    let a = 1, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * (1 - Math.abs(perlin(x * f, y * f)) * 1.6);
      n += a; a *= 0.5; f *= 2;
    }
    return s / n;
  }
  return { perlin, fbm, ridged };
}

// ── Geometría 2D ──
// Distancia de punto a polilínea; devuelve {d, t, seg, along, side}
export function distToPolyline(px, pz, pts, cum) {
  let best = Infinity, bt = 0, bseg = 0, side = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz || 1e-9;
    let t = ((px - ax) * dx + (pz - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + dx * t, qz = az + dz * t;
    const d2 = (px - qx) ** 2 + (pz - qz) ** 2;
    if (d2 < best) {
      best = d2; bt = t; bseg = i;
      side = Math.sign(dx * (pz - az) - dz * (px - ax));
    }
  }
  const along = cum ? cum[bseg] + bt * (cum[bseg + 1] - cum[bseg]) : 0;
  return { d: Math.sqrt(best), t: bt, seg: bseg, along, side };
}
export function cumulative(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++)
    c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return c;
}
// Catmull-Rom → polilínea densa
export function catmull(pts, samples = 12) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < samples; s++) {
      const t = s / samples, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}

// ── Unidades ──
export const M_TO_YD = 1.0936133;
export const MS_TO_MPH = 2.2369363;
export const MS_TO_KMH = 3.6;

export const Units = {
  dist: 'm', // 'm' | 'yd'
  speed: 'kmh', // 'kmh' | 'mph' | 'ms'
  temp: 'c',
  setFrom(settings) {
    this.dist = settings.distUnit || 'm';
    this.speed = settings.speedUnit || 'kmh';
  },
  d(m, dec = 1) { return (this.dist === 'yd' ? m * M_TO_YD : m).toFixed(dec); },
  dl() { return this.dist === 'yd' ? 'yd' : 'm'; },
  h(m, dec = 1) { return this.d(m, dec); },
  s(ms, dec = 1) {
    const v = this.speed === 'mph' ? ms * MS_TO_MPH : this.speed === 'ms' ? ms : ms * MS_TO_KMH;
    return v.toFixed(dec);
  },
  sl() { return this.speed === 'mph' ? 'mph' : this.speed === 'ms' ? 'm/s' : 'km/h'; },
  toM(v) { return this.dist === 'yd' ? v / M_TO_YD : v; },
  speedToMs(v) { return this.speed === 'mph' ? v / MS_TO_MPH : this.speed === 'ms' ? v : v / MS_TO_KMH; },
};

// ── Almacenamiento ──
const NS = 'carry.v1.';
export const Store = {
  get(k, def) {
    try { const v = localStorage.getItem(NS + k); return v == null ? def : JSON.parse(v); }
    catch { return def; }
  },
  set(k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(NS + k); } catch {} },
};

// ── DOM helpers ──
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
export function haptic(ms = 10) {
  // iOS Safari no soporta vibrate; se deja por si acaso
  try { navigator.vibrate && navigator.vibrate(ms); } catch {}
}
export function fmtDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) + ' · ' +
    d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}
export function mean(a) { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0; }
export function std(a) {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
}
