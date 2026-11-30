// ─────────────────────────────────────────────────────────────
//  CARRY · Render 3D del hoyo (Three.js)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { S, THEMES, TIMES, ARCH } from './course.js';
import { samplePath, BALL } from './physics.js';
import { Golfer } from './golfer.js';
import { clamp, lerp, makeNoise, rng, smoothstep } from './util.js';

const TMP = new THREE.Vector3();

// ── Texturas procedurales compartidas ──
let DETAIL_TEX = null, WATER_NORMAL = null;
function detailTexture() {
  if (DETAIL_TEX) return DETAIL_TEX;
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  const nz = makeNoise('detail');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    // ruido periódico: suma de senos de un perlin envuelto
    const u = x / N, v = y / N;
    let s = 0, a = 1, f = 4, n = 0;
    for (let o = 0; o < 5; o++) {
      // tileable por muestreo en toro
      const ang1 = u * Math.PI * 2, ang2 = v * Math.PI * 2;
      s += a * nz.perlin(Math.cos(ang1) * f + 10, Math.sin(ang1) * f + Math.cos(ang2) * f * 0.7 + Math.sin(ang2) * f * 0.7 * 1.3);
      n += a; a *= 0.55; f *= 2;
    }
    const val = clamp(0.5 + (s / n) * 0.9 + (Math.random() - 0.5) * 0.18, 0, 1) * 255;
    const i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = val; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  DETAIL_TEX = new THREE.CanvasTexture(c);
  DETAIL_TEX.wrapS = DETAIL_TEX.wrapT = THREE.RepeatWrapping;
  DETAIL_TEX.anisotropy = 8;
  return DETAIL_TEX;
}
function waterNormalTexture() {
  if (WATER_NORMAL) return WATER_NORMAL;
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  const hgt = new Float32Array(N * N);
  // suma de ondas periódicas
  const waves = [];
  const r = rng('waves');
  for (let k = 0; k < 14; k++) waves.push({ kx: r.int(-6, 6), ky: r.int(-6, 6), a: r.range(0.3, 1) / (1 + k * 0.2), p: r.range(0, 6.28) });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0;
    for (const w of waves) s += w.a * Math.sin(((w.kx * x + w.ky * y) / N) * Math.PI * 2 + w.p);
    hgt[y * N + x] = s;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const hx = hgt[y * N + ((x + 1) % N)] - hgt[y * N + ((x - 1 + N) % N)];
    const hy = hgt[((y + 1) % N) * N + x] - hgt[((y - 1 + N) % N) * N + x];
    const nx = -hx * 0.6, ny = -hy * 0.6, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  WATER_NORMAL = new THREE.CanvasTexture(c);
  WATER_NORMAL.wrapS = WATER_NORMAL.wrapT = THREE.RepeatWrapping;
  return WATER_NORMAL;
}

// ── Pintado de la textura de superficie ──
const S_KEYS = ['ob', 'deep', 'rough', 'first', 'fairway', 'fringe', 'green', 'tee', 'bunker', 'water', 'waste', 'path'];
function paintSurface(hole) {
  const { nx, nz, cell } = hole.grid;
  const theme = hole.theme;
  const col = theme.colors;
  const c = document.createElement('canvas');
  c.width = nx; c.height = nz;
  const g = c.getContext('2d');
  const img = g.createImageData(nx, nz);
  const d = img.data;
  const nzs = makeNoise(hole.info.seed + ':paint');
  const H = hole.height, SF = hole.surf, AL = hole.along;
  // Altura suavizada para oclusión ambiental falsa
  const blur = boxBlur(H, nx, nz, Math.max(2, Math.round(3.5 / cell)));
  const palette = [];
  const keys = ['ob', 'deep', 'rough', 'first', 'fairway', 'fringe', 'green', 'tee', 'bunker', 'water', 'waste', 'path'];
  for (const k of keys) palette.push(col[k] || [90, 140, 60]);
  const minX = hole.grid.minX, minZ = hole.grid.minZ;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      const code = SF[idx];
      const x = minX + i * cell, z = minZ + j * cell;
      let [r, gg, b] = palette[code];
      let k = 1;
      let detail = 255;
      const n1 = nzs.perlin(x / 7, z / 7), n2 = nzs.perlin(x / 2.2, z / 2.2), n3 = nzs.perlin(x / 31, z / 31);
      switch (code) {
        case S.fairway: case S.tee: {
          const s = AL[idx];
          const stripe = Math.floor((s + 2000) / 11) % 2 === 0 ? 1.07 : 0.95;
          k = stripe * (1 + n3 * 0.06 + n2 * 0.025);
          detail = 190;
          break;
        }
        case S.green: {
          const sx = Math.floor((x + 1000) / 3.2) % 2, sz = Math.floor((z + 1000) / 3.2) % 2;
          k = (sx ^ sz ? 1.045 : 0.975) * (1 + n2 * 0.015);
          detail = 120;
          break;
        }
        case S.fringe: k = 0.97 + n2 * 0.03; detail = 160; break;
        case S.first: k = 0.98 + n1 * 0.05; detail = 210; break;
        case S.rough: k = 1 + n1 * 0.09 + n2 * 0.05 + n3 * 0.07; break;
        case S.deep: {
          k = 1 + n1 * 0.12 + n2 * 0.1;
          if (theme.fescue) { // fescue dorado con vetas
            const streak = nzs.perlin(x / 0.9, z / 3.5);
            r += streak * 22; gg += streak * 18; b += streak * 6;
          }
          break;
        }
        case S.ob: k = 1 + n1 * 0.1 + n3 * 0.1; break;
        case S.bunker: {
          k = 1 + n2 * 0.04 + (Math.random() - 0.5) * 0.05;
          // borde más oscuro (labio)
          let edge = 0;
          for (const o of [-2, 2]) {
            if (SF[idx + o] !== S.bunker) edge++;
            if (SF[idx + o * nx] !== S.bunker) edge++;
          }
          if (edge) k *= 0.86;
          detail = 200;
          break;
        }
        case S.waste: {
          k = 1 + n2 * 0.08 + n1 * 0.05 + (Math.random() - 0.5) * 0.06;
          // arbustos dispersos
          if (nzs.perlin(x / 1.3, z / 1.3) > 0.42) { r = 120; gg = 118; b = 70; }
          break;
        }
        case S.water: k = 0.8; break;
      }
      // roca en las pendientes fuertes (acantilados, barrancos)
      if (code !== S.green && code !== S.fringe && code !== S.tee && code !== S.bunker && code !== S.water && i > 0 && j > 0 && i < nx - 1 && j < nz - 1) {
        const sx = (H[idx + 1] - H[idx - 1]) / (2 * cell), sz = (H[idx + nx] - H[idx - nx]) / (2 * cell);
        const slope = Math.hypot(sx, sz);
        const rk = smoothstep(0.5, 0.95, slope + n2 * 0.12);
        if (rk > 0) {
          const rc = col.rock || [120, 116, 110];
          const strata = 1 + 0.13 * Math.sin(H[idx] * 1.7 + n1 * 2) + n2 * 0.08;
          r = lerp(r, rc[0] * strata, rk); gg = lerp(gg, rc[1] * strata, rk); b = lerp(b, rc[2] * strata, rk);
          k = lerp(k, 1, rk);
        }
      }
      // salpicado: hojas caídas, brezo, pétalos…
      const spk = theme.speckle;
      if (spk && spk.codes.includes(S_KEYS[code]) && nzs.perlin(x * 1.7, z * 1.7) > 0.55 - spk.density * 1.5 && Math.random() < 0.6 + spk.density) {
        const sc = spk.colors[(Math.abs(Math.floor(x * 3 + z * 7)) % spk.colors.length)];
        r = sc[0]; gg = sc[1]; b = sc[2]; k = 0.9 + Math.random() * 0.2;
      }
      // oclusión: hondonadas más oscuras, crestas algo más claras
      const ao = clamp((H[idx] - blur[idx]) * 0.22, -0.18, 0.1);
      k *= 1 + ao;
      // orilla húmeda junto al agua
      if (code !== S.water && hole.waterLevel > -Infinity) {
        if (SF[idx + 1] === S.water || SF[idx - 1] === S.water || SF[idx + nx] === S.water || SF[idx - nx] === S.water) k *= 0.7;
      }
      const o = idx * 4;
      d[o] = clamp(r * k, 0, 255);
      d[o + 1] = clamp(gg * k, 0, 255);
      d[o + 2] = clamp(b * k, 0, 255);
      d[o + 3] = detail;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function boxBlur(src, nx, nz, rad) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let j = 0; j < nz; j++) {
    let s = 0, n = 0;
    for (let i = -rad; i <= rad; i++) { if (i >= 0 && i < nx) { s += src[j * nx + i]; n++; } }
    for (let i = 0; i < nx; i++) {
      tmp[j * nx + i] = s / n;
      const a = i - rad, b = i + rad + 1;
      if (a >= 0) { s -= src[j * nx + a]; n--; }
      if (b < nx) { s += src[j * nx + b]; n++; }
    }
  }
  for (let i = 0; i < nx; i++) {
    let s = 0, n = 0;
    for (let j = -rad; j <= rad; j++) { if (j >= 0 && j < nz) { s += tmp[j * nx + i]; n++; } }
    for (let j = 0; j < nz; j++) {
      out[j * nx + i] = s / n;
      const a = j - rad, b = j + rad + 1;
      if (a >= 0) { s -= tmp[a * nx + i]; n--; }
      if (b < nz) { s += tmp[b * nx + i]; n++; }
    }
  }
  return out;
}

// ── Geometrías de árboles ──
function jitter(geo, amt, seed) {
  const r = rng(seed);
  const p = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!map.has(key)) map.set(key, 1 + (r() - 0.5) * amt);
    const f = map.get(key);
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  geo.computeVertexNormals();
  return geo;
}
const toLin = (v) => Math.pow(v, 2.2);
function colorize(geo, rgb) {
  rgb = rgb.map(toLin);
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = rgb[0]; c[i * 3 + 1] = rgb[1]; c[i * 3 + 2] = rgb[2]; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
function treeGeometries() {
  // Cada especie: tronco (color de corteza) + copa en escala de grises que
  // se tiñe por instancia con la paleta del tema (verde, otoño, cerezo…)
  const T = {};
  const merge = (parts) => mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  const grey = (geo, v) => colorize(geo, [v, v, v]);
  const bark = [0.32, 0.22, 0.15];
  // Frondoso (roble / arce / cerezo / sombrilla)
  {
    const trunk = colorize(new THREE.CylinderGeometry(0.06, 0.1, 0.62, 7, 1).translate(0, 0.31, 0), bark);
    const branches = [];
    for (let i = 0; i < 3; i++) {
      const b = new THREE.CylinderGeometry(0.018, 0.03, 0.3, 5).translate(0, 0.15, 0);
      b.rotateZ(0.7); b.rotateY((i / 3) * Math.PI * 2 + 0.4); b.translate(0, 0.48, 0);
      branches.push(colorize(b, bark));
    }
    const blobs = [[0, 0.68, 0, 0.36], [0.17, 0.6, 0.08, 0.26], [-0.15, 0.62, -0.1, 0.27], [0.02, 0.82, -0.05, 0.25], [-0.05, 0.58, 0.18, 0.22], [0.12, 0.74, -0.14, 0.2]];
    const crown = merge(blobs.map((b, i) => grey(jitter(new THREE.IcosahedronGeometry(b[3], 2), 0.3, 'oak' + i).translate(b[0], b[1], b[2]), [0.95, 0.8, 1.0, 0.85, 0.9, 0.78][i])));
    T.oak = { trunk: merge([trunk, ...branches]), crown };
  }
  // Abedul: copa alargada, tronco blanco
  {
    const trunk = colorize(new THREE.CylinderGeometry(0.035, 0.06, 0.72, 6).translate(0, 0.36, 0), [0.86, 0.85, 0.8]);
    const crown = merge([0, 1, 2, 3].map((i) => grey(jitter(new THREE.IcosahedronGeometry(0.2, 2), 0.32, 'birch' + i).scale(1, 1.5, 1).translate((i % 2 - 0.5) * 0.12, 0.58 + i * 0.09, ((i >> 1) - 0.5) * 0.1), i % 2 ? 0.85 : 1)));
    T.birch = { trunk, crown };
  }
  // Conífera: conos apilados
  {
    const trunk = colorize(new THREE.CylinderGeometry(0.025, 0.045, 0.35, 6).translate(0, 0.175, 0), bark);
    const parts = [];
    const layers = 6;
    for (let i = 0; i < layers; i++) {
      const t = i / layers;
      const rad = 0.27 * (1 - t * 0.78), hh = 0.28;
      parts.push(grey(jitter(new THREE.ConeGeometry(rad, hh, 10, 2), 0.16, 'pine' + i).translate(0, 0.2 + t * 0.74 + hh / 2, 0), i % 2 ? 0.85 : 1));
    }
    T.pine = { trunk, crown: merge(parts) };
  }
  // Ciprés: columna estrecha
  {
    const trunk = colorize(new THREE.CylinderGeometry(0.02, 0.035, 0.15, 6).translate(0, 0.075, 0), bark);
    const crown = grey(jitter(new THREE.IcosahedronGeometry(0.5, 2), 0.18, 'cypress').scale(0.22, 0.95, 0.22).translate(0, 0.55, 0), 1);
    T.cypress = { trunk, crown };
  }
  // Palmera
  {
    const tg = new THREE.CylinderGeometry(0.018, 0.03, 0.9, 7, 10);
    const p = tg.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 0.45; p.setX(i, p.getX(i) + y * y * 0.12); p.setY(i, y); p.setZ(i, p.getZ(i) * (1 + 0.15 * Math.sin(y * 60))); }
    tg.computeVertexNormals();
    const trunk = colorize(tg, [0.47, 0.38, 0.27]);
    const fronds = [];
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2 + (k % 2) * 0.2;
      const lg = new THREE.PlaneGeometry(0.07, 0.4, 2, 8);
      const lp = lg.attributes.position;
      for (let i = 0; i < lp.count; i++) {
        const y = lp.getY(i) + 0.2;
        const w = Math.sin((y / 0.4) * Math.PI) * 1.0;
        lp.setX(i, lp.getX(i) * w);
        lp.setZ(i, -y * y * (2.0 + (k % 3) * 0.3) + Math.abs(lp.getX(i)) * 0.6);
        lp.setY(i, y * 0.9);
      }
      lg.rotateX(-Math.PI / 2.5);
      lg.rotateY(a);
      lg.translate(0.097, 0.9, 0);
      lg.computeVertexNormals();
      fronds.push(grey(lg, k % 2 ? 0.85 : 1));
    }
    T.palm = { trunk, crown: merge(fronds) };
  }
  // Cactus saguaro (todo copa)
  {
    const parts = [new THREE.CapsuleGeometry(0.12, 0.75, 4, 10).translate(0, 0.5, 0),
      new THREE.CapsuleGeometry(0.07, 0.25, 4, 8).translate(0.2, 0.55, 0),
      new THREE.CapsuleGeometry(0.06, 0.18, 4, 8).rotateZ(Math.PI / 2).translate(0.13, 0.38, 0),
      new THREE.CapsuleGeometry(0.06, 0.2, 4, 8).translate(-0.19, 0.62, 0),
      new THREE.CapsuleGeometry(0.055, 0.15, 4, 8).rotateZ(Math.PI / 2).translate(-0.12, 0.47, 0)].map((g) => grey(g, 1));
    T.cactus = { trunk: null, crown: merge(parts) };
  }
  // Tojo: arbusto con flores amarillas (color propio)
  {
    const s = jitter(new THREE.IcosahedronGeometry(0.5, 2), 0.35, 'gorse').scale(1, 0.62, 1).translate(0, 0.3, 0);
    const n = s.attributes.position.count;
    const c = new Float32Array(n * 3);
    const r = rng('gorsec');
    for (let i = 0; i < n; i++) {
      const fl = r() < 0.28;
      c[i * 3] = toLin(fl ? 0.85 : 0.22); c[i * 3 + 1] = toLin(fl ? 0.72 : 0.33); c[i * 3 + 2] = toLin(fl ? 0.12 : 0.14);
    }
    s.setAttribute('color', new THREE.BufferAttribute(c, 3));
    T.gorse = { trunk: null, crown: s.index ? s.toNonIndexed() : s, keepColor: true };
  }
  return T;
}
// especie → geometría y proporciones
const SPECIES = {
  oak: { geo: 'oak', sx: 1, sy: 1 },
  maple: { geo: 'oak', sx: 0.9, sy: 1.05 },
  cherry: { geo: 'oak', sx: 1.35, sy: 0.8 },
  umbrella: { geo: 'oak', sx: 1.7, sy: 0.62 },
  birch: { geo: 'birch', sx: 1, sy: 1 },
  pine: { geo: 'pine', sx: 1, sy: 1 },
  fir: { geo: 'pine', sx: 0.85, sy: 1.05 },
  larch: { geo: 'pine', sx: 0.8, sy: 1.1 },
  cypress: { geo: 'cypress', sx: 1, sy: 1 },
  palm: { geo: 'palm', sx: 1, sy: 1 },
  cactus: { geo: 'cactus', sx: 1, sy: 1 },
  gorse: { geo: 'gorse', sx: 1.6, sy: 1.6 },
};

let TREE_GEOS = null;
let CLOUD_TEX = null;

// ── Texto en sprite ──
function textSprite(text, opts = {}) {
  const c = document.createElement('canvas');
  const fs = opts.size || 64;
  const g = c.getContext('2d');
  g.font = `700 ${fs}px -apple-system, system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + fs;
  c.width = w; c.height = fs * 1.6;
  g.font = `700 ${fs}px -apple-system, system-ui, sans-serif`;
  g.fillStyle = opts.bg || 'rgba(10,14,12,0.72)';
  const rr = fs * 0.4;
  g.beginPath(); g.roundRect(0, 0, c.width, c.height, rr); g.fill();
  g.fillStyle = opts.color || '#fff';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: opts.depthTest ?? true, transparent: true }));
  const s = opts.scale || 1;
  sp.scale.set((c.width / c.height) * s, s, 1);
  return sp;
}

// ═════════════════════════════════════════════════════════════
export class GolfScene {
  constructor(container, opts = {}) {
    this.container = container;
    this.maxFps = opts.maxFps || 0; // límite (portada: ahorra batería)
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.62;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.05, 24000);
    this.clock = new THREE.Clock();
    this.tracers = [];
    this.labels = [];
    this.anim = null;
    this.camState = { pos: new THREE.Vector3(), look: new THREE.Vector3(), mode: 'address' };
    this.camGoal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), lerp: 4 };
    this.wind = { speed: 0, dir: 0 };
    this.onFrame = null;
    this._resize = () => this.resize();
    window.addEventListener('resize', this._resize);
    this.resize();
    this.running = true;
    const loop = (now) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      if (this.paused || document.hidden) return;
      if (this.maxFps) { if (now - (this._lastT || 0) < 1000 / this.maxFps - 3) return; this._lastT = now; }
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  // calidad reducida mientras la cámara lee la bola (menos calor y más fotogramas de análisis)
  setLowPower(on) {
    this.lowPower = on;
    this.renderer.setPixelRatio(on ? Math.min(window.devicePixelRatio || 1, 1.4) : Math.min(window.devicePixelRatio || 1, 2));
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    // en vertical, abrir el campo de visión
    this.camera.fov = w < h ? 62 : 46;
    this.camera.updateProjectionMatrix();
    for (const t of this.tracers) t.material.resolution.set(w, h);
    this.w = w; this.h = h;
  }

  dispose() {
    this.running = false;
    window.removeEventListener('resize', this._resize);
    this.clearScene();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  clearScene() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m.map && m.map !== DETAIL_TEX) m.map.dispose(); m.dispose(); }
      }
    });
    this.scene.clear();
    this.tracers = [];
    this.clouds = null;
  }

  // ── Construcción del hoyo ──
  async loadHole(hole, env = {}) {
    this.clearScene();
    this.hole = hole;
    const theme = hole.theme;
    const scene = this.scene;
    if (!TREE_GEOS) TREE_GEOS = treeGeometries();

    // Cielo
    const sky = new Sky();
    sky.scale.setScalar(20000);
    const su = sky.material.uniforms;
    const time = TIMES[hole.course.time] || TIMES.afternoon;
    this.timePreset = time;
    su.turbidity.value = time.turbidity;
    su.rayleigh.value = time.rayleigh;
    su.mieCoefficient.value = 0.005;
    su.mieDirectionalG.value = 0.8;
    const phi = THREE.MathUtils.degToRad(90 - (env.sunElevation ?? time.elevation));
    const thetaS = THREE.MathUtils.degToRad(env.sunAzimuth ?? time.azimuth);
    const sun = new THREE.Vector3().setFromSphericalCoords(1, phi, thetaS);
    su.sunPosition.value.copy(sun);
    scene.add(sky);
    this.sunDir = sun.clone();
    // Entorno para reflejos (agua, bola)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const sky2 = sky.clone(); envScene.add(sky2);
    const envRT = pmrem.fromScene(envScene, 0.02);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // Luces
    this.renderer.toneMappingExposure = time.exposure;
    const hemi = new THREE.HemisphereLight(time.elevation < 12 ? 0xffd9b8 : 0xcfe3ff, 0x4a5a30, time.hemi);
    scene.add(hemi);
    const dl = new THREE.DirectionalLight(time.sun, time.sunI);
    dl.castShadow = true;
    dl.shadow.mapSize.set(this.lowPower ? 1024 : 2048, this.lowPower ? 1024 : 2048);
    const sc = dl.shadow.camera;
    sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 10; sc.far = 900;
    sc.updateProjectionMatrix();
    dl.shadow.bias = -0.0003;
    dl.shadow.normalBias = 0.05;
    scene.add(dl); scene.add(dl.target);
    this.sun = dl;

    // Niebla con color del horizonte
    const FOG = { midday: 0xcfe0ee, morning: 0xdde5ea, afternoon: 0xd4e0ea, golden: 0xeed4b0, sunset: 0xeeb48c, overcast: 0xc4cad0 };
    const fogCol = new THREE.Color(FOG[hole.course.time] ?? 0xd4e0ea);
    if (hole.themeKey === 'desert' || hole.themeKey === 'canyon') fogCol.lerp(new THREE.Color(0xe8cfa8), 0.35);
    scene.fog = new THREE.Fog(fogCol, time.fogNear, time.fogFar);

    // Terreno
    this.buildTerrain(hole);
    this.buildSurroundings(hole);
    if (hole.waterLevel > -Infinity) this.buildWater(hole);
    this.buildTrees(hole);
    this.buildScatter(hole);
    this.buildClouds(hole, time);
    this.buildTeeSign(hole);
    this.buildProps(hole);
    // Bola
    // Golfista
    this.golfer = new Golfer({ shirt: this.golferShirt || 0xff5a1f, handed: this.golferHanded || 'R' });
    scene.add(this.golfer.group);
    const ballGeo = new THREE.SphereGeometry(BALL.r, 24, 16);
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0, emissive: 0x222222 });
    this.ball = new THREE.Mesh(ballGeo, ballMat);
    this.ball.castShadow = true;
    scene.add(this.ball);
    // halo para ver la bola en vuelo
    const gc = document.createElement('canvas'); gc.width = gc.height = 64;
    const gg = gc.getContext('2d');
    const grad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,255,255,0.8)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = grad; gg.fillRect(0, 0, 64, 64);
    const gt = new THREE.CanvasTexture(gc);
    this.ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, transparent: true, depthWrite: false, opacity: 0.9 }));
    this.ballGlow.visible = false;
    scene.add(this.ballGlow);
    // Sombra falsa de la bola (para alturas)
    const shc = document.createElement('canvas'); shc.width = shc.height = 64;
    const sg = shc.getContext('2d');
    const sgrad = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
    sgrad.addColorStop(0, 'rgba(0,0,0,0.55)'); sgrad.addColorStop(1, 'rgba(0,0,0,0)');
    sg.fillStyle = sgrad; sg.fillRect(0, 0, 64, 64);
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shc), transparent: true, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    scene.add(this.ballShadow);

    // Retícula de objetivo
    const ring = new THREE.Group();
    const rmat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
    const r1 = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), rmat);
    const r2 = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.48, 40), rmat);
    const cross1 = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.05), rmat);
    const cross2 = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 2.4), rmat);
    for (const m of [r1, r2, cross1, cross2]) { m.rotation.x = -Math.PI / 2; ring.add(m); }
    ring.renderOrder = 5;
    this.reticle = ring;
    scene.add(ring);
    // Línea de apuntado en el suelo (puntos)
    const dots = new THREE.BufferGeometry();
    dots.setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3));
    this.aimDots = new THREE.Points(dots, new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false, transparent: true, opacity: 0.6, depthWrite: false }));
    scene.add(this.aimDots);
    // Marcas de caída
    this.markers = new THREE.Group();
    scene.add(this.markers);
    // Partículas de pendiente
    this.slopes = null;

    this.resize();
    this.renderer.compile(scene, this.camera);
  }

  buildTerrain(hole) {
    const { minX, minZ, cell, nx, nz } = hole.grid;
    let step = 1;
    while ((nx / step) * (nz / step) > 190000) step++;
    const gx = Math.floor((nx - 1) / step) + 1, gz = Math.floor((nz - 1) / step) + 1;
    const pos = new Float32Array(gx * gz * 3), uv = new Float32Array(gx * gz * 2);
    for (let j = 0; j < gz; j++) for (let i = 0; i < gx; i++) {
      const si = Math.min(i * step, nx - 1), sj = Math.min(j * step, nz - 1);
      const k = j * gx + i;
      pos[k * 3] = minX + si * cell;
      pos[k * 3 + 1] = hole.height[sj * nx + si];
      pos[k * 3 + 2] = minZ + sj * cell;
      uv[k * 2] = (si + 0.5) / nx; uv[k * 2 + 1] = (sj + 0.5) / nz;
    }
    const idx = new Uint32Array((gx - 1) * (gz - 1) * 6);
    let p = 0;
    for (let j = 0; j < gz - 1; j++) for (let i = 0; i < gx - 1; i++) {
      const a = j * gx + i, b = a + 1, c = a + gx, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b;
      idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const canvas = paintSurface(hole);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.surfaceCanvas = canvas;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.93, metalness: 0 });
    const detail = detailTexture();
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.detailMap = { value: detail };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform sampler2D detailMap;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          float dStr = diffuseColor.a;
          diffuseColor.a = 1.0;
          float dn = texture2D(detailMap, vWPos.xz * 0.55).r * 0.55 + texture2D(detailMap, vWPos.xz * 0.11).r * 0.45;
          float dist = distance(vWPos, cameraPosition);
          float fade = 1.0 - smoothstep(25.0, 220.0, dist);
          float amt = mix(0.12, 0.42, dStr) * (0.35 + 0.65 * fade);
          diffuseColor.rgb *= 1.0 + (dn - 0.5) * amt * 2.0;
          // brillo de hierba en contraluz
          diffuseColor.rgb *= 0.96 + 0.08 * texture2D(detailMap, vWPos.xz * 0.023).r;
        `);
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.terrain = mesh;
  }

  buildSurroundings(hole) {
    const theme = hole.theme;
    const { minX, minZ, W, D } = hole.grid;
    const cx = minX + W / 2, cz = minZ + D / 2;
    this.center = new THREE.Vector3(cx, 0, cz);
    // Suelo exterior: gran disco con ruido, casando con el borde del raster
    const H = hole.height;
    let edgeSum = 0, edgeN = 0;
    const { nx, nz } = hole.grid;
    for (let i = 0; i < nx; i += 4) { edgeSum += H[i] + H[(nz - 1) * nx + i]; edgeN += 2; }
    for (let j = 0; j < nz; j += 4) { edgeSum += H[j * nx] + H[j * nx + nx - 1]; edgeN += 2; }
    const edgeH = edgeSum / edgeN;
    let minH = Infinity;
    for (let i = 0; i < H.length; i += 7) if (H[i] < minH) minH = H[i];
    const R = 4200;
    const seg = 240;
    const geo = new THREE.PlaneGeometry(R * 2, R * 2, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const nzN = makeNoise(hole.info.seed + ':outer');
    const colors = new Float32Array(p.count * 3);
    const ob = theme.colors.ob;
    const tc = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + cx, z = p.getZ(i) + cz;
      // distancia fuera del rectángulo del hoyo
      const dx = Math.max(minX - x, 0, x - (minX + W)), dz = Math.max(minZ - z, 0, z - (minZ + D));
      const out = Math.hypot(dx, dz);
      let y = edgeH - 1.2 + nzN.fbm(x / 300, z / 300, 3) * 14 * smoothstep(40, 600, out) - smoothstep(0, 12, out) * 0.5;
      // si está dentro del rectángulo, hundido bajo el terreno
      if (out <= 0) y = minH - 30;
      let col = [ob[0] / 255, ob[1] / 255, ob[2] / 255];
      if (theme.ocean) {
        // costa: playa y caída al mar (en un lado, o alrededor de la isla)
        const coast = theme.ocean === 'all' ? out - (150 + nzN.perlin(Math.atan2(x - cx, z - cz) * 2, 1) * 70) : x - (minX + W + 140 + nzN.perlin(z / 200, 1) * 80);
        if (coast > -30) { y = lerp(y, edgeH - 9, smoothstep(0, 60, coast)); const sand = hole.themeKey === 'tropical' ? [0.32, 0.3, 0.3] : [0.86, 0.8, 0.64]; col = coast < 40 && coast > -30 ? sand : col; }
      }
      p.setY(i, y);
      const v = 0.9 + nzN.perlin(x / 90, z / 90) * 0.2;
      tc.setRGB(col[0] * v, col[1] * v, col[2] * v, THREE.SRGBColorSpace);
      colors[i * 3] = tc.r; colors[i * 3 + 1] = tc.g; colors[i * 3 + 2] = tc.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const outer = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    outer.position.set(cx, 0, cz);
    outer.receiveShadow = false;
    this.scene.add(outer);
    // Bosque lejano (anillo de árboles instanciados)
    if (theme.treeDensity > 0.5) {
      const kind = theme.trees[0];
      const sp = SPECIES[kind] || SPECIES.oak;
      const pal = (theme.leaf && (theme.leaf[kind] || theme.leaf.default)) || [[70, 120, 45]];
      const n = 900;
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
      const inst = new THREE.InstancedMesh(TREE_GEOS[sp.geo].crown, mat, n);
      const fc = new THREE.Color();
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pp = new THREE.Vector3();
      const rr = rng(hole.info.seed + ':far');
      let k = 0;
      for (let t = 0; t < n * 3 && k < n; t++) {
        const ang = rr() * Math.PI * 2;
        const dist = rr.range(Math.max(W, D) * 0.55 + 30, Math.max(W, D) * 0.55 + 700);
        const x = cx + Math.sin(ang) * dist, z = cz + Math.cos(ang) * dist;
        const dx = Math.max(minX - x, 0, x - (minX + W)), dz = Math.max(minZ - z, 0, z - (minZ + D));
        if (Math.hypot(dx, dz) < 15) continue;
        if (theme.ocean === 'side' && x > minX + W + 100) continue;
        if (theme.ocean === 'all' && Math.hypot(dx, dz) > 120) continue;
        const hh = rr.range(theme.treeH[0], theme.treeH[1]) * 1.1;
        const y = edgeH - 1.2 + nzN.fbm(x / 300, z / 300, 3) * 14 * smoothstep(40, 600, Math.hypot(dx, dz)) - 0.5;
        pp.set(x, y, z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rr() * 6.28); s.set(hh, hh, hh);
        s.set(hh * sp.sx, hh * sp.sy, hh * sp.sx);
        m.compose(pp, q, s); inst.setMatrixAt(k, m);
        const c = pal[Math.floor(rr() * pal.length)];
        fc.setRGB(c[0] / 255 * 0.9, c[1] / 255 * 0.9, c[2] / 255 * 0.9, THREE.SRGBColorSpace);
        inst.setColorAt(k++, fc);
      }
      inst.count = k;
      this.scene.add(inst);
    }
    // Montañas
    const mt = theme.mountains;
    if (mt.h > 0) {
      const segs = 380, rings = 8;
      const mg = new THREE.CylinderGeometry(mt.dist, mt.dist + 600, 1, segs, rings, true);
      const mp = mg.attributes.position;
      const mc = new Float32Array(mp.count * 3);
      const base = new THREE.Color(mt.color);
      const snow = new THREE.Color(0xf2f4f8);
      for (let i = 0; i < mp.count; i++) {
        const x = mp.getX(i), z = mp.getZ(i), yv = mp.getY(i) + 0.5; // 0 abajo, 1 arriba
        const ang = Math.atan2(x, z);
        const ridge = (Math.max(0, nzN.ridged(Math.cos(ang) * 2.4 + 7, Math.sin(ang) * 2.4 + 7, 4) - 0.25) * 1.5 + 0.1 * nzN.perlin(Math.cos(ang) * 8 + 50, Math.sin(ang) * 8 + 50)) * (0.5 + 0.5 * (nzN.perlin(Math.cos(ang) * 1.6 + 20, Math.sin(ang) * 1.6 + 20) * 0.5 + 0.6));
        let hgt = mt.h * ridge;
        if (mt.mesa) hgt = Math.min(hgt, mt.h * 0.62) * (0.85 + 0.15 * Math.round(ridge * 3) / 3);
        if (mt.volcano) {
          const dv = Math.abs(Math.atan2(Math.sin(ang - 2.2), Math.cos(ang - 2.2)));
          hgt = Math.max(hgt * 0.35, mt.h * clamp(1.15 - dv * 3.2, 0, 1) * (dv < 0.04 ? 0.9 : 1));
        }
        const y = yv > 0.5 ? edgeH - 20 + hgt * (yv) : edgeH - 40;
        mp.setY(i, y);
        // radio: la parte superior entra hacia dentro
        const rad = lerp(mt.dist + 600, mt.dist, yv);
        mp.setX(i, Math.sin(ang) * rad); mp.setZ(i, Math.cos(ang) * rad);
        const hn = clamp((y - edgeH) / (mt.h * 0.9), 0, 1);
        const c = base.clone().multiplyScalar(0.75 + hn * 0.4);
        if (mt.snow && hn > 0.45) c.lerp(snow, smoothstep(0.45, 0.75, hn) * 0.9);
        if (mt.mesa) c.multiplyScalar(0.85 + 0.2 * Math.sin(y * 0.09));
        mc[i * 3] = c.r; mc[i * 3 + 1] = c.g; mc[i * 3 + 2] = c.b;
      }
      mg.setAttribute('color', new THREE.BufferAttribute(mc, 3));
      mg.computeVertexNormals();
      const mm = new THREE.Mesh(mg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true }));
      mm.position.set(cx, 0, cz);
      this.scene.add(mm);
    }
    // Océano
    if (theme.ocean) {
      const og = new THREE.PlaneGeometry(9000, 9000);
      og.rotateX(-Math.PI / 2);
      const wn = waterNormalTexture().clone();
      wn.needsUpdate = true;
      wn.repeat.set(600, 600);
      const om = new THREE.MeshStandardMaterial({ color: 0x1d4d63, roughness: 0.12, metalness: 0.2, normalMap: wn, normalScale: new THREE.Vector2(0.6, 0.6) });
      const ocean = new THREE.Mesh(og, om);
      if (theme.ocean === 'all') ocean.position.set(cx, edgeH - 7, cz);
      else ocean.position.set(cx + 4600 - (cx - (minX + W + 180)), edgeH - 7, cz);
      om.color.set(hole.themeKey === 'tropical' ? 0x166a80 : 0x1d4d63);
      this.scene.add(ocean);
      this.oceanTex = wn;
    }
  }

  buildWater(hole) {
    const { minX, minZ, cell, nx, nz } = hole.grid;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let idx = 0; idx < hole.surf.length; idx++) {
      if (hole.surf[idx] !== S.water) continue;
      const i = idx % nx, j = (idx / nx) | 0;
      const x = minX + i * cell, z = minZ + j * cell;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    if (!isFinite(x0)) return;
    const pad = 6;
    const g = new THREE.PlaneGeometry(x1 - x0 + pad * 2, z1 - z0 + pad * 2);
    g.rotateX(-Math.PI / 2);
    const wn = waterNormalTexture();
    wn.repeat.set((x1 - x0) / 9, (z1 - z0) / 9);
    const mat = new THREE.MeshStandardMaterial({
      color: { tropical: 0x1e8494, alpine: 0x2d7480, desert: 0x2a7480, sakura: 0x2e5c54, canyon: 0x2d6a6a }[hole.themeKey] ?? 0x24505a, roughness: 0.06, metalness: 0.15, normalMap: wn, normalScale: new THREE.Vector2(0.35, 0.35),
      transparent: true, opacity: 0.9, envMapIntensity: 1.3,
    });
    const m = new THREE.Mesh(g, mat);
    m.position.set((x0 + x1) / 2, hole.waterLevel, (z0 + z1) / 2);
    m.receiveShadow = true;
    this.scene.add(m);
    this.waterTex = wn;
  }

  buildTrees(hole) {
    const theme = hole.theme;
    const byKind = {};
    for (const t of hole.trees) (byKind[t.kind] ||= []).push(t);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const leafOf = (kind) => (theme.leaf && (theme.leaf[kind] || theme.leaf.default)) || [[70, 120, 45]];
    for (const [kind, list] of Object.entries(byKind)) {
      const sp = SPECIES[kind] || SPECIES.oak;
      const G = TREE_GEOS[sp.geo];
      const palette = leafOf(kind);
      const parts = [['crown', G.crown], ['trunk', G.trunk]];
      for (const [part, geo] of parts) {
        if (!geo) continue;
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: part === 'crown' ? 0.82 : 0.95, metalness: 0, side: sp.geo === 'palm' && part === 'crown' ? THREE.DoubleSide : THREE.FrontSide });
        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        inst.castShadow = true; inst.receiveShadow = true;
        list.forEach((t, i) => {
          const var1 = 0.88 + t.tint * 0.3;
          const sx = t.h * sp.sx * (sp.geo === 'oak' ? 0.9 + ((t.tint * 7) % 1) * 0.3 : 1), sy = t.h * sp.sy;
          p.set(t.x, t.y - 0.1, t.z); q.setFromAxisAngle(up, t.rot); s.set(sx, sy, sx);
          m.compose(p, q, s); inst.setMatrixAt(i, m);
          if (part === 'crown' && !G.keepColor) {
            const c = palette[Math.floor(t.tint * 997) % palette.length];
            col.setRGB((c[0] / 255) * var1, (c[1] / 255) * var1, (c[2] / 255) * var1, THREE.SRGBColorSpace);
          } else col.setRGB(var1 * 0.95, var1 * 0.95, var1 * 0.95);
          inst.setColorAt(i, col);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        this.scene.add(inst);
      }
    }
  }

  // ── Vegetación y rocas dispersas (decorativo) ──
  buildScatter(hole) {
    const sc = hole.theme.scatter || {};
    const W = hole.world;
    const { minX, minZ, W: GW, D: GD } = hole.grid;
    const r = rng(hole.info.seed + ':scatter');
    const area = GW * GD;
    const allowed = (code, kind) => {
      if (kind === 'tuft' || kind === 'flower' || kind === 'heather') return code === S.rough || code === S.deep || code === S.ob || code === S.waste;
      if (kind === 'rock') return code === S.deep || code === S.ob || code === S.waste || code === S.rough;
      return code === S.deep || code === S.ob || code === S.waste;
    };
    const geos = {
      rock: () => jitter(new THREE.IcosahedronGeometry(0.5, 1), 0.45, 'rock').scale(1, 0.6, 1),
      bush: () => colorize(jitter(new THREE.IcosahedronGeometry(0.5, 1), 0.35, 'bush').scale(1, 0.7, 1).translate(0, 0.25, 0), [1, 1, 1]),
      heather: () => colorize(jitter(new THREE.IcosahedronGeometry(0.5, 1), 0.4, 'heath').scale(1, 0.45, 1).translate(0, 0.15, 0), [1, 1, 1]),
      tuft: () => {
        const parts = [];
        for (let k = 0; k < 3; k++) { const pl = new THREE.PlaneGeometry(0.5, 0.5, 1, 1).translate(0, 0.25, 0); pl.rotateY((k / 3) * Math.PI); parts.push(colorize(pl, [1, 1, 1])); }
        return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
      },
      flower: () => colorize(new THREE.IcosahedronGeometry(0.5, 0).scale(1, 0.5, 1).translate(0, 0.3, 0), [1, 1, 1]),
    };
    const theme = hole.theme;
    const colorsFor = {
      rock: [theme.colors.rock || [120, 116, 110]],
      bush: theme.leaf?.bush || (hole.themeKey === 'autumn' ? [[150, 80, 40], [110, 100, 40], [70, 90, 40]] : hole.themeKey === 'canyon' || hole.themeKey === 'desert' ? [[110, 110, 70], [96, 104, 66]] : [[56, 92, 40], [66, 104, 46], [48, 82, 36]]),
      heather: [[140, 76, 140], [120, 64, 120], [160, 96, 156]],
      tuft: theme.fescue ? [[196, 178, 110], [180, 166, 100]] : [[96, 130, 56], [110, 140, 60], [130, 140, 70]],
      flower: [[240, 220, 80], [240, 240, 240], [220, 90, 140], [180, 120, 220]],
    };
    const counts = { rock: 260, bush: 320, heather: 700, tuft: 1400, flower: 400 };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const tilt = new THREE.Euler();
    for (const [kind, dens] of Object.entries(sc)) {
      if (!dens || !geos[kind]) continue;
      const n = Math.round(counts[kind] * dens * Math.min(1.6, area / 180000));
      const geo = geos[kind]();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: kind === 'tuft' ? THREE.DoubleSide : THREE.FrontSide, alphaTest: 0 });
      const inst = new THREE.InstancedMesh(geo, mat, n);
      inst.castShadow = kind === 'rock' || kind === 'bush';
      inst.receiveShadow = true;
      const pal = colorsFor[kind];
      let k = 0;
      for (let t = 0; t < n * 6 && k < n; t++) {
        const x = minX + r() * GW, z = minZ + r() * GD;
        const code = W.surfCode(x, z);
        if (!allowed(code, kind)) continue;
        if (hole.greenDist && hole.greenDist(x, z) < 6) continue;
        // agrupar por manchas
        const nrm = W.normal(x, z);
        const steep = 1 - nrm[1];
        if (kind === 'rock' && steep < 0.05 && r() < 0.6) continue; // más rocas en laderas
        if (kind !== 'rock' && steep > 0.25) continue;
        const size = kind === 'rock' ? r.range(0.4, 2.6) * (1 + steep * 3) : kind === 'bush' ? r.range(0.8, 2.2) : kind === 'heather' ? r.range(0.6, 1.4) : kind === 'tuft' ? r.range(0.5, 1.1) : r.range(0.12, 0.22);
        p.set(x, W.height(x, z) - (kind === 'rock' ? size * 0.2 : 0.02), z);
        tilt.set((r() - 0.5) * (kind === 'rock' ? 0.8 : 0.15), r() * 6.28, (r() - 0.5) * (kind === 'rock' ? 0.8 : 0.15));
        q.setFromEuler(tilt);
        s.set(size * r.range(0.8, 1.3), size * (kind === 'tuft' ? r.range(0.8, 1.6) : 1), size * r.range(0.8, 1.3));
        m.compose(p, q, s); inst.setMatrixAt(k, m);
        const c = pal[Math.floor(r() * pal.length)];
        const v = r.range(0.85, 1.12);
        col.setRGB((c[0] / 255) * v, (c[1] / 255) * v, (c[2] / 255) * v, THREE.SRGBColorSpace);
        inst.setColorAt(k, col);
        k++;
      }
      inst.count = k;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.scene.add(inst);
    }
  }

  // ── Nubes (billboards procedurales) ──
  buildClouds(hole, time) {
    const amount = time.clouds ?? 0.5;
    if (amount <= 0) return;
    if (!CLOUD_TEX) {
      const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d');
      const img = g.createImageData(N, N);
      const nz = makeNoise('clouds');
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = x / N - 0.5, v = y / N - 0.5;
        const fall = Math.max(0, 1 - Math.hypot(u * 1.0, v * 1.9) * 2.1);
        const n = nz.fbm(x / 48, y / 48, 5) * 0.5 + 0.5;
        const a = clamp((n * fall - 0.18) * 2.6, 0, 1);
        const shade = 0.78 + 0.22 * clamp(1 - v * 1.6, 0, 1);
        const i = (y * N + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = shade * 255; img.data[i + 3] = a * 255;
      }
      g.putImageData(img, 0, 0);
      CLOUD_TEX = new THREE.CanvasTexture(c);
      CLOUD_TEX.colorSpace = THREE.SRGBColorSpace;
    }
    const r = rng(hole.info.seed + ':clouds');
    const n = Math.round(10 + amount * 28);
    const tint = new THREE.Color(time.sun).lerp(new THREE.Color(0xffffff), time.elevation > 20 ? 0.85 : 0.35);
    if (time.clouds >= 1) tint.set(0xc8ced6);
    this.clouds = [];
    for (let i = 0; i < n; i++) {
      const mat = new THREE.SpriteMaterial({ map: CLOUD_TEX, color: tint, transparent: true, opacity: r.range(0.55, 0.95) * Math.min(1, amount + 0.3), depthWrite: false, fog: false });
      const spr = new THREE.Sprite(mat);
      const ang = r() * Math.PI * 2, dist = r.range(700, 3200);
      spr.position.set(this.center.x + Math.sin(ang) * dist, r.range(260, 720) + dist * 0.06, this.center.z + Math.cos(ang) * dist);
      const sz = r.range(500, 1300) * (time.clouds >= 1 ? 1.5 : 1);
      spr.scale.set(sz, sz * r.range(0.32, 0.5), 1);
      spr.userData.drift = r.range(1.5, 4);
      this.scene.add(spr);
      this.clouds.push(spr);
    }
  }

  // ── Cartel del tee ──
  buildTeeSign(hole) {
    if (hole.range) return;
    const W = hole.world, tee = hole.teePos;
    const side = -1;
    const x = tee.x + Math.cos(tee.heading) * 5 * side - Math.sin(tee.heading) * 3, z = tee.z - Math.sin(tee.heading) * 5 * side - Math.cos(tee.heading) * 3;
    const y = W.height(x, z);
    const c = document.createElement('canvas'); c.width = 512; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#1b2a1f'; g.fillRect(0, 0, 512, 300);
    g.strokeStyle = '#c9a75a'; g.lineWidth = 10; g.strokeRect(10, 10, 492, 280);
    g.fillStyle = '#f3e9cf'; g.textAlign = 'center';
    g.font = '700 38px Georgia, serif'; g.fillText(hole.course.name.toUpperCase(), 256, 70);
    g.font = '800 110px Georgia, serif'; g.fillText(String(hole.number), 150, 200);
    g.font = '600 40px Georgia, serif';
    g.fillText('PAR 3', 350, 150);
    g.fillText(`${Math.round(hole.yards)} m`, 350, 200);
    g.font = 'italic 30px Georgia, serif'; g.fillStyle = '#c9a75a';
    g.fillText((ARCH[hole.arch]?.name || ''), 256, 262);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 0.05), [
      new THREE.MeshStandardMaterial({ color: 0x3a2a1a }), new THREE.MeshStandardMaterial({ color: 0x3a2a1a }),
      new THREE.MeshStandardMaterial({ color: 0x3a2a1a }), new THREE.MeshStandardMaterial({ color: 0x3a2a1a }),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), new THREE.MeshStandardMaterial({ color: 0x3a2a1a }),
    ]);
    board.position.set(x, y + 1.05, z);
    board.rotation.y = tee.heading + Math.PI;
    board.castShadow = true;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.0, 8), new THREE.MeshStandardMaterial({ color: 0x3a2a1a }));
    post.position.set(x, y + 0.5, z);
    this.scene.add(board, post);
    // lava-bolas y banco junto al tee
    const bx = tee.x - Math.cos(tee.heading) * 6 - Math.sin(tee.heading) * 4, bz = tee.z + Math.sin(tee.heading) * 6 - Math.cos(tee.heading) * 4;
    const by = W.height(bx, bz);
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.9 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.42), wood);
    seat.position.set(bx, by + 0.45, bz); seat.rotation.y = tee.heading;
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.38, 0.05), wood);
    back.position.set(bx - Math.cos(tee.heading) * 0, by + 0.72, bz); back.rotation.y = tee.heading;
    back.translateZ(-0.2);
    for (const o of [-0.7, 0.7]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.4), new THREE.MeshStandardMaterial({ color: 0x2a2a2a }));
      leg.position.set(bx, by + 0.22, bz); leg.rotation.y = tee.heading; leg.translateX(o);
      this.scene.add(leg);
    }
    seat.castShadow = back.castShadow = true;
    this.scene.add(seat, back);
  }

  buildProps(hole) {
    const W = hole.world;
    // Bandera y hoyo
    if (hole.pin && !hole.range) {
      const px = hole.pin.x, pz = hole.pin.z, py = W.height(px, pz);
      const flag = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 2.3, 8), new THREE.MeshStandardMaterial({ color: 0xf6f6f0, roughness: 0.4 }));
      pole.position.y = 1.15; pole.castShadow = true;
      flag.add(pole);
      const fg = new THREE.PlaneGeometry(0.55, 0.36, 12, 6);
      fg.translate(0.275, 0, 0);
      const fm = new THREE.MeshStandardMaterial({ color: hole.number % 2 ? 0xe0262b : 0xf2c018, side: THREE.DoubleSide, roughness: 0.8 });
      const cloth = new THREE.Mesh(fg, fm);
      cloth.position.y = 2.1; cloth.castShadow = true;
      flag.add(cloth);
      this.flagCloth = cloth;
      this.flagBase = fg.attributes.position.array.slice();
      flag.position.set(px, py, pz);
      this.scene.add(flag);
      this.flag = flag;
      // copa
      const cup = new THREE.Mesh(new THREE.CircleGeometry(0.054, 32), new THREE.MeshBasicMaterial({ color: 0x0b0b0b }));
      cup.rotation.x = -Math.PI / 2;
      const n = W.normal(px, pz);
      cup.position.set(px, py + 0.006, pz);
      cup.lookAt(px + n[0], py + n[1] + 0.006, pz + n[2]);
      this.scene.add(cup);
      const liner = new THREE.Mesh(new THREE.RingGeometry(0.054, 0.062, 32), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      liner.position.copy(cup.position); liner.quaternion.copy(cup.quaternion); liner.position.y += 0.001;
      this.scene.add(liner);
    }
    // Barras de salida
    const tee = hole.teePos;
    const teeCol = { black: 0x111111, white: 0xffffff, yellow: 0xf2c63a, blue: 0x2f6bd8, red: 0xd83a2f }[hole.teeKey] || 0xffffff;
    for (const side of [-1, 1]) {
      const x = tee.x + Math.cos(tee.heading) * 3.2 * side, z = tee.z - Math.sin(tee.heading) * 3.2 * side;
      const mk = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({ color: teeCol, roughness: 0.4 }));
      mk.position.set(x, W.height(x, z) + 0.08, z); mk.castShadow = true;
      this.scene.add(mk);
    }
    // Marcadores de distancia
    const mcol = { 200: 0x2f6bd8, 150: 0xf3c63a, 100: 0xd83a2f };
    for (const mk of hole.markers) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8), new THREE.MeshStandardMaterial({ color: mcol[mk.d] || 0xffffff }));
      post.position.set(mk.x, W.height(mk.x, mk.z) + 0.45, mk.z); post.castShadow = true;
      this.scene.add(post);
    }
    // Estacas OB
    if (hole.obStakes.length) {
      const g = new THREE.CylinderGeometry(0.035, 0.035, 1.0, 6);
      const inst = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xf4f4f4 }), hole.obStakes.length);
      const m = new THREE.Matrix4();
      hole.obStakes.forEach((s, i) => { m.makeTranslation(s.x, W.height(s.x, s.z) + 0.5, s.z); inst.setMatrixAt(i, m); });
      inst.castShadow = true;
      this.scene.add(inst);
    }
    // Campo de prácticas: banderas y carteles
    if (hole.range) {
      for (const t of hole.targets) {
        const y = W.height(t.x, t.d);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }));
        pole.position.set(t.x, y + 1.5, t.d); pole.castShadow = true;
        this.scene.add(pole);
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6), new THREE.MeshStandardMaterial({ color: 0xe0262b, side: THREE.DoubleSide }));
        fl.position.set(t.x + 0.45, y + 2.7, t.d);
        this.scene.add(fl);
        const sp = textSprite(`${t.d} m`, { scale: 4.5 });
        sp.position.set(t.x, y + 6, t.d);
        this.scene.add(sp);
        t.sprite = sp;
      }
      // alfombra de tee
      const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshStandardMaterial({ color: 0x2f6a34, roughness: 1 }));
      mat.rotation.x = -Math.PI / 2; mat.position.set(0, W.height(0, 0) + 0.01, 0);
      this.scene.add(mat);
    }
  }

  // ── Estado de la bola ──
  // Golfista junto a la bola, mirando a ella, con el palo elegido
  placeGolfer(aim, clubId, color, handed) {
    if (!this.golfer || !this.ball) return;
    if (color) { this.golferShirt = color; this.golfer.setShirt(color); }
    if (handed && handed !== this.golfer.handed) { this.golfer.handed = handed; this.golferHanded = handed; }
    if (clubId) this.golfer.setClub(clubId);
    const W = this.hole.world;
    this.golfer.place(this.ball.position, aim, (x, z) => W.height(x, z));
    this.golfer.group.visible = true;
  }
  golferSwing(opts) { return this.golfer ? this.golfer.swing(opts) : Promise.resolve(); }

  placeBall(x, z) {
    const y = this.hole.world.height(x, z) + BALL.r;
    this.ball.position.set(x, y, z);
    this.ballShadow.visible = false;
  }

  setAim(angle, carry, from) {
    this.aim = angle;
    const W = this.hole.world;
    const bx = from ? from[0] : this.ball.position.x, bz = from ? from[2] : this.ball.position.z;
    const tx = bx + Math.sin(angle) * carry, tz = bz + Math.cos(angle) * carry;
    const ty = W.height(tx, tz);
    this.reticle.position.set(tx, ty + 0.15, tz);
    const sc = clamp(carry * 0.028, 0.6, 7);
    this.reticle.scale.setScalar(sc);
    this.reticle.visible = carry > 2;
    this.aimTarget = new THREE.Vector3(tx, ty, tz);
    // puntos sobre el suelo
    const pa = this.aimDots.geometry.attributes.position;
    const n = pa.count;
    for (let i = 0; i < n; i++) {
      const f = (i + 1) / (n + 1);
      const x = bx + (tx - bx) * f, z = bz + (tz - bz) * f;
      pa.setXYZ(i, x, W.height(x, z) + 0.12, z);
    }
    pa.needsUpdate = true;
    this.aimDots.visible = carry > 2;
  }
  showAim(v) { this.reticle.visible = v; this.aimDots.visible = v; }

  // ── Cámaras ──
  view(mode, opts = {}) {
    this.camState.mode = mode;
    const b = this.ball.position;
    const a = this.aim ?? 0;
    const fwd = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const W = this.hole.world;
    if (mode === 'address') {
      const back = opts.back ?? 3.6, up = opts.up ?? 1.45;
      const p = b.clone().addScaledVector(fwd, -back);
      p.y = Math.max(W.height(p.x, p.z), b.y) + up;
      // mirar hacia el objetivo (suelo): la bola queda abajo y el green visible
      const ahead = clamp(this.aimTarget ? Math.hypot(this.aimTarget.x - b.x, this.aimTarget.z - b.z) : 80, 25, 160);
      const lk = b.clone().addScaledVector(fwd, ahead);
      lk.y = W.height(lk.x, lk.z) + 1.0;
      this.setCam(p, lk, opts.instant ? 100 : 3.5);
    } else if (mode === 'green') {
      const hp = this.hole.pin ? new THREE.Vector3(this.hole.pin.x, W.height(this.hole.pin.x, this.hole.pin.z), this.hole.pin.z) : b.clone().addScaledVector(fwd, 5);
      const dist = Math.hypot(hp.x - b.x, hp.z - b.z);
      const back = clamp(1.8 + dist * 0.15, 2, 5.5);
      const p = b.clone().addScaledVector(fwd, -back);
      p.y = W.height(p.x, p.z) + clamp(0.9 + dist * 0.06, 1, 2.6);
      const lk = b.clone().lerp(hp, 0.6);
      this.setCam(p, lk, opts.instant ? 100 : 3);
    } else if (mode === 'greenTop') {
      const hp = new THREE.Vector3(this.hole.pin.x, W.height(this.hole.pin.x, this.hole.pin.z), this.hole.pin.z);
      const mid = b.clone().lerp(hp, 0.5);
      const dist = Math.hypot(hp.x - b.x, hp.z - b.z);
      const p = mid.clone().addScaledVector(fwd, -dist * 0.35);
      p.y += clamp(dist * 1.1, 6, 30);
      this.setCam(p, mid, 3);
    } else if (mode === 'top') {
      const p = b.clone().addScaledVector(fwd, -30);
      p.y += 120;
      this.setCam(p, b.clone().addScaledVector(fwd, 120), 3);
    }
  }
  setCam(pos, look, speed = 4) {
    this.camGoal.pos.copy(pos);
    this.camGoal.look.copy(look);
    this.camGoal.lerp = speed;
    if (speed >= 100) { this.camState.pos.copy(pos); this.camState.look.copy(look); }
  }

  // Sobrevuelo del hoyo (intro)
  flyover(duration = 4.2) {
    const h = this.hole;
    if (!h || h.range) return Promise.resolve();
    const W = h.world;
    const pts = [];
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const s = lerp(h.teePos.s ?? 0, h.pathLen, i / n);
      const p = h.pointAt(s);
      pts.push(new THREE.Vector3(p[0], W.height(p[0], p[1]), p[1]));
    }
    const pin = new THREE.Vector3(h.pin.x, W.height(h.pin.x, h.pin.z), h.pin.z);
    return new Promise((res) => {
      this.anim = {
        type: 'flyover', t: 0, dur: duration,
        update: (t) => {
          const f = smoothstep(0, 1, t / duration);
          const seg = f * n;
          const i = Math.min(n - 1, Math.floor(seg));
          const p = pts[i].clone().lerp(pts[i + 1], seg - i);
          const height = lerp(45, 30, f) + h.pathLen * 0.05;
          const back = lerp(60, 70, f);
          const dir = pin.clone().sub(p).setY(0).normalize();
          if (!isFinite(dir.x) || dir.lengthSq() < 0.5) dir.set(0, 0, 1);
          const cam = p.clone().addScaledVector(dir, -back); cam.y += height;
          const look = p.clone().lerp(pin, 0.5 + f * 0.5);
          this.setCam(cam, look, t < 0.05 ? 100 : 6);
          if (t >= duration) { this.anim = null; res(); }
        },
      };
    });
  }

  // ── Animación de un golpe ──
  playShot(result, opts = {}) {
    const path = result.path;
    const speed = opts.speed || 1;
    const tracer = this.makeTracer(opts.color || 0xff5a1f, opts.width || 3.5);
    const flightEnd = result.hangTime;
    const pts = [];
    let lastIdx = 0;
    const fwdDir = new THREE.Vector3(result.carryPos[0] - result.start[0], 0, result.carryPos[2] - result.start[2]).normalize();
    if (!isFinite(fwdDir.x)) fwdDir.set(0, 0, 1);
    const isPutt = result.hangTime === 0;
    const camMode = opts.cam || 'chase';
    const start = new THREE.Vector3(...result.start);
    const carry = new THREE.Vector3(...result.carryPos);
    const camPos0 = this.camState.pos.clone();
    // cámara de TV: lateral a la zona de caída
    const right = new THREE.Vector3(fwdDir.z, 0, -fwdDir.x);
    const tvPos = carry.clone().addScaledVector(fwdDir, 22).addScaledVector(right, (result.carrySide > 0 ? -1 : 1) * 28);
    tvPos.y = this.hole.world.height(tvPos.x, tvPos.z) + 7;
    this.showAim(false);
    this.markers.clear();
    this._gcam = null;
    return new Promise((res) => {
      this.anim = {
        type: 'shot', t: 0,
        update: (tt, dt) => {
          const t = tt * speed;
          const p = samplePath(path, t);
          this.ball.position.set(p.x, p.y, p.z);
          // trazador (solo vuelo, y botes)
          const lim = Math.min(t, result.duration);
          while (lastIdx < path.length && path[lastIdx].t <= lim) {
            const q = path[lastIdx];
            if (q.t <= flightEnd + 0.001 || isPutt) pts.push(q.x, q.y, q.z);
            lastIdx++;
          }
          if (t <= flightEnd) pts.push(p.x, p.y, p.z);
          if (pts.length >= 6) {
            tracer.geometry.setPositions(pts);
            tracer.computeLineDistances();
            tracer.visible = true;
          }
          if (t <= flightEnd) pts.length -= 3;
          // cámara
          const b = this.ball.position;
          if (isPutt) {
            const c = start.clone().addScaledVector(fwdDir, -2.2); c.y = this.hole.world.height(c.x, c.z) + 1.3;
            const look = b.clone();
            this.setCam(c.lerp(b.clone().addScaledVector(fwdDir, -2.5).setY(b.y + 1.1), clamp(t / 3, 0, 0.7)), look, 4);
          } else if (camMode === 'tv' && t > flightEnd * 0.35) {
            this.setCam(tvPos, b, 2.5);
          } else if (camMode === 'greencam' && t > flightEnd * 0.32 && this.hole.pin) {
            // cámara de TV detrás del green, mirando la bola que llega
            if (!this._gcam) {
              const pin = this.hole.pin;
              const W = this.hole.world;
              const sgn = (result.carrySide || 0) > 0 ? -1 : 1;
              const gp = new THREE.Vector3(pin.x, 0, pin.z).addScaledVector(fwdDir, 15).addScaledVector(right, sgn * 7);
              gp.y = Math.max(W.height(gp.x, gp.z), W.height(pin.x, pin.z)) + 2.6;
              this._gcam = gp;
            }
            this.setCam(this._gcam, b, 3.5);
          } else if (camMode === 'tee') {
            // cámara fija detrás del jugador: se ve toda la parábola
            const c = start.clone().addScaledVector(fwdDir, -7); c.y = start.y + 3.2;
            const look = b.clone().lerp(start.clone().addScaledVector(fwdDir, 60), 0.35);
            this.setCam(c, look, 2.2);
          } else {
            // seguimiento: la cámara avanza por la línea de juego a ~55% del progreso de la bola
            const hd = Math.hypot(b.x - start.x, b.z - start.z);
            const along = hd * (t < flightEnd ? 0.55 : 0.75) - (t < flightEnd ? 8 : 16);
            const c = start.clone().addScaledVector(fwdDir, Math.max(-8, along));
            const gh = this.hole.world.height(c.x, c.z);
            c.y = Math.max(gh + 3, start.y + 3 + Math.min(result.height * 0.55, 25) * clamp(t / Math.max(flightEnd * 0.5, 0.01), 0, 1));
            const pos = camPos0.clone().lerp(c, clamp(t / 0.5, 0, 1));
            this.setCam(pos, b, t < flightEnd ? 3.5 : 1.8);
          }
          // halo y sombra
          const dist = this.camera.position.distanceTo(b);
          this.ballGlow.visible = dist > 8;
          this.ballGlow.position.copy(b);
          const gs = dist * 0.012;
          this.ballGlow.scale.set(gs, gs, 1);
          const gy = this.hole.world.height(b.x, b.z);
          this.ballShadow.visible = b.y - gy > 0.3;
          this.ballShadow.position.set(b.x, gy + 0.05, b.z);
          const ss = 0.12 + (b.y - gy) * 0.02;
          this.ballShadow.scale.set(ss, ss, 1);
          if (opts.onProgress) opts.onProgress(t, p);
          if (t >= result.duration + 0.35) {
            this.anim = null;
            this.ballGlow.visible = false; this.ballShadow.visible = false;
            if (!result.water) this.addMarker(result.carryPos, 0xffffff);
            res();
          }
        },
      };
    });
  }

  // Bolas de los otros jugadores (multijugador)
  setOthers(list) {
    if (!this.othersGroup || !this.othersGroup.parent) { this.othersGroup = new THREE.Group(); this.scene.add(this.othersGroup); }
    for (const c of [...this.othersGroup.children]) { this.othersGroup.remove(c); c.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); }
    const W = this.hole.world;
    for (const o of list) {
      const y = W.height(o.x, o.z);
      const g = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.r * 1.6, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
      ball.position.y = BALL.r * 1.6;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.4, 28), new THREE.MeshBasicMaterial({ color: o.color, transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05;
      const tag = textSprite(o.name, { scale: 0.9, bg: o.color + 'cc' });
      tag.position.y = 1.6;
      g.add(ball, ring, tag);
      g.position.set(o.x, y, o.z);
      this.othersGroup.add(g);
    }
  }

  makeTracer(color, width) {
    const geo = new LineGeometry();
    geo.setPositions([0, 0, 0, 0, 0, 0]);
    const mat = new LineMaterial({ color, linewidth: width, worldUnits: false, transparent: true, opacity: 0.95, depthTest: true });
    mat.resolution.set(this.w, this.h);
    const line = new Line2(geo, mat);
    line.visible = false;
    line.frustumCulled = false;
    this.scene.add(line);
    this.tracers.push(line);
    // los trazadores antiguos se desvanecen
    for (const t of this.tracers.slice(0, -1)) t.material.opacity = Math.max(0.25, t.material.opacity * 0.65);
    while (this.tracers.length > 12) { const o = this.tracers.shift(); this.scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
    return line;
  }
  clearTracers() {
    for (const t of this.tracers) { this.scene.remove(t); t.geometry.dispose(); t.material.dispose(); }
    this.tracers = [];
    this.markers.clear();
  }
  addMarker(p, color) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(p[0], this.hole.world.height(p[0], p[2]) + 0.08, p[2]);
    this.markers.add(m);
  }

  // ── Lectura del green: partículas que fluyen pendiente abajo ──
  showSlopes(on) {
    if (!on) { if (this.slopes) { this.scene.remove(this.slopes.pts); this.slopes.pts.geometry.dispose(); this.slopes = null; } return; }
    if (this.slopes || !this.hole.green) return;
    const N = 650;
    const g = this.hole.green;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
    pts.renderOrder = 4;
    this.scene.add(pts);
    const parts = [];
    const spawn = (p) => {
      for (let k = 0; k < 20; k++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * g.r * 1.3;
        const x = g.x + Math.sin(a) * r, z = g.z + Math.cos(a) * r;
        if (this.hole.greenDist(x, z) < 0.5) { p.x = x; p.z = z; p.life = 1 + Math.random() * 2.5; p.age = 0; return; }
      }
      p.x = g.x; p.z = g.z; p.life = 1; p.age = 0;
    };
    for (let i = 0; i < N; i++) { const p = {}; spawn(p); p.age = Math.random() * p.life; parts.push(p); }
    this.slopes = { pts, parts, spawn };
  }
  updateSlopes(dt) {
    const s = this.slopes;
    if (!s) return;
    const W = this.hole.world;
    const pa = s.pts.geometry.attributes.position, ca = s.pts.geometry.attributes.color;
    s.parts.forEach((p, i) => {
      const n = W.normal(p.x, p.z);
      const slope = Math.hypot(n[0], n[2]); // ~ seno de la pendiente
      p.x += n[0] * dt * 18 * 0.6; p.z += n[2] * dt * 18 * 0.6;
      p.age += dt;
      if (p.age > p.life || this.hole.greenDist(p.x, p.z) > 1) s.spawn(p);
      pa.setXYZ(i, p.x, W.height(p.x, p.z) + 0.04, p.z);
      // color: blanco/cian (llano) → amarillo (2%) → rojo (≥3,5%)
      const pct = slope * 100;
      const t = clamp(pct / 3.5, 0, 1);
      const fade = Math.min(1, p.age * 3, (p.life - p.age) * 3);
      const r = t < 0.5 ? lerp(0.55, 1, t * 2) : 1, gg = t < 0.5 ? lerp(0.95, 0.85, t * 2) : lerp(0.85, 0.2, (t - 0.5) * 2), b = t < 0.5 ? lerp(1, 0.2, t * 2) : 0.12;
      ca.setXYZ(i, r * fade, gg * fade, b * fade);
    });
    pa.needsUpdate = true; ca.needsUpdate = true;
  }

  // Proyección a pantalla (para etiquetas HTML)
  project(x, y, z) {
    TMP.set(x, y, z).project(this.camera);
    return { x: (TMP.x * 0.5 + 0.5) * this.w, y: (-TMP.y * 0.5 + 0.5) * this.h, behind: TMP.z > 1 };
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.time = (this.time || 0) + dt;
    if (this.anim) { this.anim.t += dt; this.anim.update(this.anim.t, dt); }
    // cámara suavizada
    const k = 1 - Math.exp(-this.camGoal.lerp * dt);
    this.camState.pos.lerp(this.camGoal.pos, k);
    this.camState.look.lerp(this.camGoal.look, Math.min(1, k * 1.4));
    // no atravesar el terreno
    if (this.hole) {
      const gh = this.hole.world.height(this.camState.pos.x, this.camState.pos.z);
      if (this.camState.pos.y < gh + 0.6) this.camState.pos.y = gh + 0.6;
    }
    this.camera.position.copy(this.camState.pos);
    this.camera.lookAt(this.camState.look);
    // sol/sombras siguen a la zona de interés
    if (this.sun && this.hole) {
      const focus = this.camState.look.clone().lerp(this.camState.pos, 0.5);
      this.sun.target.position.copy(focus);
      this.sun.position.copy(focus).addScaledVector(this.sunDir, 400);
    }
    // bandera ondeando
    if (this.flagCloth) {
      const pa = this.flagCloth.geometry.attributes.position;
      const base = this.flagBase;
      const ws = 0.4 + this.wind.speed * 0.25;
      for (let i = 0; i < pa.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const f = x / 0.55;
        pa.setZ(i, Math.sin(this.time * (4 + ws * 2) - x * 9 + y * 2) * 0.06 * f * ws);
        pa.setY(i, y - f * f * Math.max(0, 0.08 - ws * 0.02));
      }
      pa.needsUpdate = true;
      this.flagCloth.geometry.computeVertexNormals();
      this.flagCloth.rotation.y = -this.wind.dir + Math.PI / 2;
    }
    if (this.waterTex) { this.waterTex.offset.x = this.time * 0.012; this.waterTex.offset.y = this.time * 0.007; }
    if (this.oceanTex) { this.oceanTex.offset.x = this.time * 0.004; }
    if (this.clouds) for (const c of this.clouds) c.position.x += c.userData.drift * dt;
    if (this.slopes) this.updateSlopes(dt);
    // la bola en reposo siempre visible: escalar si está lejos
    if (this.ball) {
      const d = this.camera.position.distanceTo(this.ball.position);
      const s = Math.max(1.5, d / 20);
      this.ball.scale.setScalar(s);
    }
    if (this.golfer) this.golfer.update(dt);
    if (this.onFrame) this.onFrame(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
