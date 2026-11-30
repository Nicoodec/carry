// ─────────────────────────────────────────────────────────────
//  CARRY · Armado del golpe
//  La app NO lee nada hasta que levantas la mano dentro del recuadro
//  azul (por encima de la cabeza o al lado). Así mover la bola, la
//  zapatilla o el palo en el address nunca se toman por un golpe.
//  Detección: diferencia con un fondo adaptativo en bloques dentro del
//  recuadro, robusta a cambios de exposición (se resta la mediana).
// ─────────────────────────────────────────────────────────────
import { Settings } from './state.js';
import { Rig } from './rig.js';
import { FAKE } from './fakecam.js';

const BALL_R_MM = 21.335;
export const ARM_MODES = [['auto', 'Automático'], ['off', 'Siempre']];
const ARM_TIMEOUT = 45; // s armado sin golpear → se desarma

export class ArmWatcher {
  constructor(tracker) {
    this.T = tracker;
    this.armed = false;
    this.handUp = false;
    this.frac = 0;
    this.listeners = [];
    this.bg = null;
    this.zoneKey = '';
    this.upSince = 0; this.downSince = 0;
    this.readySince = 0; this.searchSince = 0;
    this.armedAt = 0;
    this.handSeenAt = 0;
    this.autoZoneN = null;
  }
  // (el modo 'mano' se retiró: cualquier valor antiguo se trata como automático)
  get mode() { const m = Settings.data.armMode; return m === 'off' ? 'off' : 'auto'; }
  on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((f) => f !== fn); }; }
  emit(type, extra) { for (const f of this.listeners) { try { f(type, extra); } catch (e) { console.error(e); } } }

  // Recuadro de la mano (normalizado 0–1): el dibujado o uno automático según la bola
  zoneN(w, h) {
    const rig = Rig.get();
    if (rig?.armZone) return rig.armZone;
    const d = this.T.detector;
    const b = d.ball || d.cand;
    let bx, by, r;
    if (b) { bx = b.x; by = b.y; r = b.r; }
    else if (rig?.ballZone) { bx = rig.ballZone.x * w; by = rig.ballZone.y * h; r = rig.ballZone.r * w; }
    else if (rig?.hitZone) { const z = rig.hitZone; bx = (z.x0 + z.x1) / 2 * w; by = (z.y0 + z.y1) / 2 * h; r = d.cfg.expR || 6; }
    else return this.autoZoneN;
    // reutilizar mientras la bola no se mueva mucho (para que el fondo no se reinicie)
    if (this.autoZoneN && this._autoRef && Math.hypot(this._autoRef.x - bx / w, this._autoRef.y - by / h) < 0.03) return this.autoZoneN;
    const s = (r / BALL_R_MM) * 0.72; // px/mm a la distancia del jugador (~0,8 m más lejos que la bola)
    const right = Settings.data.targetDir !== 'left';
    let x0, x1, y0, y1;
    // 1º: mano por encima de la cabeza (2,0–2,6 m)
    y0 = by - 2600 * s; y1 = by - 1950 * s; x0 = bx - 450 * s; x1 = bx + 450 * s;
    if (y0 < h * 0.02) {
      // no cabe arriba: brazo extendido hacia el lado de atrás (lejos del vuelo), a la altura del hombro
      y0 = by - 1750 * s; y1 = by - 1200 * s;
      if (right) { x1 = bx - 550 * s; x0 = bx - 1150 * s; } else { x0 = bx + 550 * s; x1 = bx + 1150 * s; }
    }
    // dentro de la imagen y con un tamaño mínimo útil
    const minW = w * 0.08, minH = h * 0.1;
    if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
    if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
    const sh = (a0, a1, lo, hi) => (a0 < lo ? [lo, a1 + (lo - a0)] : a1 > hi ? [a0 - (a1 - hi), hi] : [a0, a1]);
    [x0, x1] = sh(x0, x1, w * 0.02, w * 0.98);
    [y0, y1] = sh(y0, y1, h * 0.02, h * 0.98);
    // nunca encima de la zona de golpeo (la mano taparía la bola): subirlo por encima de ella
    const hz = rig?.hitZone;
    if (hz) {
      const m = 0.03;
      const inter = x0 / w < hz.x1 + m && x1 / w > hz.x0 - m && y0 / h < hz.y1 + m && y1 / h > hz.y0 - m;
      if (inter) { const hh = y1 - y0; y1 = Math.max(h * 0.02 + hh, (hz.y0 - m) * h); y0 = y1 - hh; }
    }
    this.autoZoneN = { x0: x0 / w, x1: x1 / w, y0: y0 / h, y1: y1 / h, auto: true };
    this._autoRef = { x: bx / w, y: by / h };
    return this.autoZoneN;
  }

  // Se llama con cada fotograma analizado (después del detector)
  update(frame) {
    const { w, h, luma, t } = frame;
    this.lastT = t;
    const mode = this.mode;
    const d = this.T.detector;
    // tiempos de bola fija / perdida
    if (d.state === 'ready') { this.readySince ||= t; this.searchSince = 0; }
    else if (d.state === 'searching') { this.searchSince ||= t; this.readySince = 0; }
    if (mode === 'off') { this.setArmed(d.state === 'ready' || d.state === 'tracking', t, true); return; }
    if (mode === 'auto') {
      // se arma sola con la bola quieta 1,2 s; se desarma si la bola se pierde
      if (!this.armed && d.state === 'ready' && t - this.readySince > 1.2) this.setArmed(true, t);
    }
    if (mode === 'hand') this.watchHand(frame);
    if (this.armed) {
      if (d.state === 'searching' && this.searchSince && t - this.searchSince > 0.5) { this.setArmed(false, t); this.emit('lost'); }
      else if (mode === 'hand' && d.state === 'ready' && t - this.armedAt > ARM_TIMEOUT) { this.setArmed(false, t); this.emit('timeout'); }
    }
  }

  watchHand(frame) {
    const { w, h, luma, t } = frame;
    const z = this.zoneN(w, h);
    if (!z) { this.frac = 0; return; }
    if (FAKE && typeof window !== 'undefined') window.__armZoneN = z;
    const X0 = Math.max(0, Math.floor(z.x0 * w)), X1 = Math.min(w - 1, Math.ceil(z.x1 * w));
    const Y0 = Math.max(0, Math.floor(z.y0 * h)), Y1 = Math.min(h - 1, Math.ceil(z.y1 * h));
    const B = Math.max(4, Math.round(Math.min(X1 - X0, Y1 - Y0) / 22)); // ~22 bloques en el lado corto
    const nx = Math.max(1, Math.floor((X1 - X0) / B)), ny = Math.max(1, Math.floor((Y1 - Y0) / B));
    const key = `${X0},${Y0},${nx},${ny},${B},${w}`;
    if (key !== this.zoneKey) { this.zoneKey = key; this.bg = null; }
    const cur = new Float32Array(nx * ny);
    for (let by = 0; by < ny; by++) for (let bx = 0; bx < nx; bx++) {
      let s = 0, n = 0;
      const ys = Y0 + by * B, xs = X0 + bx * B;
      for (let y = ys; y < ys + B; y += 2) { const ro = y * w; for (let x = xs; x < xs + B; x += 2) { s += luma[ro + x]; n++; } }
      cur[by * nx + bx] = s / n;
    }
    if (!this.bg) { this.bg = Float32Array.from(cur); this.upSince = 0; this.frac = 0; this.bgT = t; return; }
    // diferencia con el fondo, sin el cambio global de exposición (mediana)
    const diff = new Float32Array(cur.length);
    for (let i = 0; i < cur.length; i++) diff[i] = cur[i] - this.bg[i];
    const sorted = Array.from(diff).sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    // ruido: desviación absoluta mediana (no la estropea una mano que ocupe hasta la mitad del recuadro)
    const dev = Array.from(diff, (x) => Math.abs(x - med)).sort((a, b) => a - b);
    const mad = dev[dev.length >> 1] * 1.4826;
    const thr = Math.max(16, mad * 4);
    let ch = 0;
    for (let i = 0; i < diff.length; i++) if (Math.abs(diff[i] - med) > thr) ch++;
    const frac = ch / diff.length;
    this.frac = frac;
    // fondo adaptativo: rápido al principio, lento después; congelado con la mano arriba
    const warm = t - this.bgT < 1.5;
    if (!this.handUp && frac < 0.1) {
      const a = warm ? 0.25 : 0.03;
      for (let i = 0; i < cur.length; i++) this.bg[i] += (cur[i] - this.bg[i]) * a;
    } else if (!this.handUp && frac >= 0.1) {
      // algo cambia pero aún no es "mano": adaptarse muy despacio (sombras, nubes)
      for (let i = 0; i < cur.length; i++) this.bg[i] += (cur[i] - this.bg[i]) * 0.004;
    }
    if (warm) return;
    // mano arriba: ≥ 12 % del recuadro cambia durante ≥ 0,25 s · abajo: < 5 % durante 0,3 s
    if (!this.handUp) {
      if (frac > 0.12) { this.upSince ||= t; if (t - this.upSince >= 0.25) this.onHandUp(t); }
      else this.upSince = 0;
    } else {
      if (frac < 0.05) { this.downSince ||= t; if (t - this.downSince >= 0.3) { this.handUp = false; this.downSince = 0; this.upSince = 0; this.emit('handDown'); } }
      else this.downSince = 0;
      // si se queda "arriba" mucho rato (algo se ha quedado dentro), aprender ese nuevo fondo
      if (t - this.handUpAt > 6) { this.bg = Float32Array.from(cur); this.handUp = false; this.upSince = 0; }
    }
  }

  onHandUp(t) {
    this.handUp = true; this.handUpAt = t; this.downSince = 0;
    this.handSeenAt = performance.now();
    this.emit('hand');
    if (this.mode !== 'hand') return;
    const d = this.T.detector;
    if (this.armed) return;
    // justo después de un golpe el palo (subida del final del swing) pasa por el recuadro: no es la mano
    if (d.state === 'tracking' || d.state === 'cooldown' || (this.consumedAt && t - this.consumedAt < 3.5)) return;
    if (d.state !== 'ready') {
      if (!this.noballAt || t - this.noballAt > 6) { this.noballAt = t; this.emit('noball'); }
      return;
    }
    this.setArmed(true, t);
  }

  setArmed(v, t, silent) {
    if (v === this.armed) return;
    this.armed = v;
    if (v) this.armedAt = t;
    if (!silent) this.emit(v ? 'armed' : 'disarmed');
  }
  // después de leer (o intentar leer) un golpe: hay que volver a armar
  consume() { this.consumedAt = this.lastT || 0; if (this.mode !== 'off') { this.armed = false; this.readySince = 0; } }
  reset() { this.armed = false; this.bg = null; this.handUp = false; this.upSince = 0; this.readySince = 0; this.searchSince = 0; }
}

// Recuadro de la mano (armado) en un lienzo: map(x, y) convierte coordenadas de trabajo a pantalla
export function drawArmZone(g, tracker, map, opts = {}) {
  const A = tracker?.arm;
  if (!A || A.mode !== 'hand') return;
  const cw = tracker.canvas.width, ch = tracker.canvas.height;
  if (!cw) return;
  const z = A.zoneN(cw, ch);
  if (!z) return;
  const a = map(z.x0 * cw, z.y0 * ch), b = map(z.x1 * cw, z.y1 * ch);
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y);
  const on = A.handUp, armed = A.armed;
  g.save();
  g.fillStyle = on ? 'rgba(74,163,255,0.30)' : armed ? 'rgba(61,220,132,0.10)' : 'rgba(74,163,255,0.10)';
  g.fillRect(x, y, w, hh);
  g.strokeStyle = armed ? '#3ddc84' : '#4aa3ff'; g.lineWidth = opts.lw || 2.5; g.setLineDash(on ? [] : [8, 6]);
  g.strokeRect(x, y, w, hh); g.setLineDash([]);
  const fs = opts.fs || 12;
  g.font = `800 ${fs}px -apple-system, system-ui`; g.fillStyle = armed ? '#3ddc84' : '#4aa3ff';
  g.textAlign = 'center';
  const tx = x + w / 2, ty = y + hh / 2 + fs * 0.35;
  if (opts.mirror) { g.translate(tx, 0); g.scale(-1, 1); g.translate(-tx, 0); }
  g.fillText(armed ? 'ARMADO' : '✋ MANO AQUÍ', tx, ty);
  g.restore();
}
