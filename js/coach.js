// ─────────────────────────────────────────────────────────────
//  CARRY · Ayudante antes de cada tiro
//  El trípode siempre está en el mismo sitio, así que la bola tiene
//  una MARCA guardada. Antes de cada golpe compara la bola con su
//  marca (en centímetros reales) y vigila que el trípode no se haya
//  movido y que haya luz. Habla solo cuando hace falta.
// ─────────────────────────────────────────────────────────────
import { Rig, KIND_FOV } from './rig.js';
import { Settings } from './state.js';

const BALL_R_MM = 21.335;
export const REF_W = 128, REF_H = 72;

// Miniatura de luminancia de la escena (para saber si el trípode se mueve)
export function sceneThumb(srcCanvas) {
  const c = document.createElement('canvas'); c.width = REF_W; c.height = REF_H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(srcCanvas, 0, 0, REF_W, REF_H);
  const d = g.getImageData(0, 0, REF_W, REF_H).data;
  const out = new Uint8Array(REF_W * REF_H);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return out;
}
export const thumbToB64 = (u8) => btoa(String.fromCharCode(...u8));
export const b64ToThumb = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Desplazamiento de la escena respecto a la referencia (robusto a que el jugador esté en la imagen)
export function sceneShift(cur, ref) {
  let mc = 0, mr = 0;
  for (let i = 0; i < cur.length; i++) { mc += cur[i]; mr += ref[i]; }
  const off = (mr - mc) / cur.length; // compensar cambios de luz
  const R = 6;
  // solo píxeles con textura (bordes): red, árboles, líneas… lo que no se mueve
  const grads = [], idxs = [];
  for (let y = R + 1; y < REF_H - R - 1; y++) for (let x = R + 1; x < REF_W - R - 1; x++) {
    const i = y * REF_W + x;
    const g = Math.abs(ref[i + 1] - ref[i - 1]) + Math.abs(ref[i + REF_W] - ref[i - REF_W]);
    grads.push(g); idxs.push(i);
  }
  const sorted = grads.slice().sort((a, b) => b - a);
  const gthr = Math.max(8, sorted[Math.floor(sorted.length * 0.2)] || 8);
  const mask = idxs.filter((_, k) => grads[k] >= gthr);
  if (mask.length < 60) return { s0: 0, best: { dx: 0, dy: 0, s: 0 }, weak: true };
  const hist = new Uint32Array(256);
  let best = { dx: 0, dy: 0, s: Infinity }, s0 = 0;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    hist.fill(0);
    for (const i of mask) hist[Math.min(255, Math.abs(cur[i + dy * REF_W + dx] + off - ref[i]) | 0)]++;
    let acc = 0, p = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= mask.length * 0.5) { p = v; break; } }
    if (dx === 0 && dy === 0) s0 = p;
    if (p < best.s) best = { dx, dy, s: p };
  }
  return { s0, best };
}

export class ShotCoach {
  constructor(tracker) {
    this.tracker = tracker;
    this.lastShiftCheck = 0;
    this.movedHits = 0;
    this.moved = false;
    this.ref = null;
    const rig = Rig.get();
    if (rig?.bgRef) { try { this.ref = b64ToThumb(rig.bgRef); } catch {} }
  }

  // Devuelve { level: 'ok'|'fix'|'none'|'alert', title, detail, voice, arrow }
  // Estado antes del golpe, con el ARMADO: hasta levantar la mano no se lee nada
  evaluate() {
    const ev = this.evaluateBase();
    if (ev.level !== 'ok') return ev;
    const A = this.tracker.arm;
    if (!A || A.mode === 'off') return ev;
    if (A.armed) return { level: 'ok', title: 'LISTO · GOLPEA', detail: '', voice: null }; // la voz la pone el aviso de "lista"
    if (A.mode === 'auto') return { level: 'none', title: 'BOLA VISTA…', detail: 'Un segundo quieta y lista' };
    return { level: 'none', title: 'LEVANTA LA MANO ✋', detail: 'En el recuadro azul para armar el golpe', voice: 'Levanta la mano para armar.', once: true, hand: true };
  }

  evaluateBase() {
    const T = this.tracker, d = T.detector;
    const rig = Rig.get() || {};
    const zone = rig.ballZone;
    const w = T.canvas.width || 960, h = T.canvas.height || 540;
    const now = performance.now();
    // 1. ¿Se ha movido el trípode? (cada 1,5 s)
    if (this.ref && now - this.lastShiftCheck > 1500 && T.frameCount > 5) {
      this.lastShiftCheck = now;
      const cur = sceneThumb(T.canvas);
      const { s0, best } = sceneShift(cur, this.ref);
      const shifted = (best.dx || best.dy) && s0 > best.s * 1.5 + 2 && s0 >= 7;
      const changed = s0 >= 30;
      this.movedHits = shifted || changed ? this.movedHits + 1 : 0;
      this.moved = this.movedHits >= 2;
      this.shift = best;
    }
    if (this.moved) {
      return { level: 'alert', title: 'TRÍPODE MOVIDO', detail: 'Vuelve a dejarlo como estaba o repite la preparación', voice: 'Parece que el trípode se ha movido. Vuelve a dejarlo como estaba, o repite la preparación.' };
    }
    // 2. Luz
    // la luz solo es un problema si la BOLA no se ve bien (un fondo oscuro es bueno)
    const L = T.stats?.meanLuma ?? 100;
    const b = d.ball || d.cand;
    if (T.black) return { level: 'alert', title: 'SIN IMAGEN', detail: 'La cámara da imagen negra: probando otro modo…', voice: 'La cámara no da imagen. Pruebo otro modo.' };
    if (!b && L < 12 && (T.frameCount || 0) > 90) return { level: 'alert', title: 'FALTA LUZ', detail: 'La imagen está muy oscura', voice: 'Está muy oscuro. Necesito más luz.' };
    if (T._lastFrameWall && performance.now() - T._lastFrameWall > 2500) return { level: 'alert', title: 'CÁMARA PARADA', detail: 'Reiniciando la cámara…', voice: 'La cámara se ha parado. La reinicio.' };
    // 3. Bola
    if (!b && rig.hitZone) return { level: 'none', title: 'COLOCA LA BOLA', detail: 'Dentro de la zona verde', voice: 'Coloca la bola dentro de la zona.' };
    if (!b) return { level: 'none', title: 'COLOCA LA BOLA', detail: zone ? 'En su marca, como en la preparación' : 'Delante de la cámara', voice: zone ? 'Coloca la bola en su marca.' : 'Coloca la bola.' };
    // con zona de golpeo dibujada, la bola dentro de la zona ya está bien colocada
    if (!zone || rig.hitZone) return d.state === 'ready' ? { level: 'ok', title: 'LISTO · GOLPEA', detail: '', voice: 'Lista. Golpea.' } : { level: 'none', title: 'FIJANDO BOLA…', detail: '' };
    // 4. Distancia a la marca, en centímetros reales
    const r0 = zone.r * w;
    const mmPerPx = BALL_R_MM / Math.max(b.r, 1);
    const dirSign = Settings.data.targetDir === 'right' ? 1 : -1;
    const dxMM = (b.x - zone.x * w) * mmPerPx * dirSign; // + = hacia el objetivo
    const fov = KIND_FOV[rig.kind] || 90;
    const fpx = (w / 2) / Math.tan((fov * Math.PI) / 360);
    const Z0 = (fpx * BALL_R_MM) / r0, Z = (fpx * BALL_R_MM) / b.r;
    const dzMM = Z - Z0; // + = más lejos de la cámara que su marca
    const cm = (v) => Math.max(1, Math.round(Math.abs(v) / 10));
    const tolX = 70, tolZ = 140;
    if (Math.abs(dxMM) > tolX && Math.abs(dxMM) >= Math.abs(dzMM) * 0.6) {
      const n = cm(dxMM);
      return dxMM > 0
        ? { level: 'fix', title: `ATRASA LA BOLA ${n} cm`, detail: 'Está más hacia el objetivo que su marca', voice: `Bola ${n} centímetros adelantada. Atrásala.`, arrow: -dirSign }
        : { level: 'fix', title: `ADELANTA LA BOLA ${n} cm`, detail: 'Está más atrás que su marca', voice: `Bola ${n} centímetros retrasada. Adelántala hacia el objetivo.`, arrow: dirSign };
    }
    if (Math.abs(dzMM) > tolZ) {
      const n = cm(dzMM);
      return dzMM > 0
        ? { level: 'fix', title: `ACERCA LA BOLA ${n} cm`, detail: 'Más hacia la cámara', voice: `Acerca la bola unos ${n} centímetros hacia la cámara.` }
        : { level: 'fix', title: `ALEJA LA BOLA ${n} cm`, detail: 'Más hacia ti, lejos de la cámara', voice: `Aleja la bola unos ${n} centímetros de la cámara.` };
    }
    if (d.state !== 'ready') return { level: 'none', title: 'FIJANDO BOLA…', detail: 'Bien colocada' };
    return { level: 'ok', title: 'LISTO · GOLPEA', detail: 'Bola en su marca', voice: 'Bien colocada. Golpea.' };
  }
}
