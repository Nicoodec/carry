// ─────────────────────────────────────────────────────────────
//  CARRY · Tracking de bola por cámara (vista frontal / face-on)
//
//  Principio: el teléfono en trípode mira perpendicular a la línea de
//  objetivo. El diámetro aparente de la bola (42,67 mm) da la escala
//  mm/px en el plano de vuelo. Al impactar, la bola desaparece de su
//  posición; en los fotogramas siguientes se busca la estela brillante
//  y se ajusta una recta posición-tiempo → velocidad y ángulo de salida.
// ─────────────────────────────────────────────────────────────
import { clamp } from './util.js';
import { FAKE, fakeStream, fakeEnumerate } from './fakecam.js';

const BALL_R_MM = 21.335;

// Lentes del iPhone 17 Pro (FOV horizontal aprox. en 16:9 apaisado)
export const LENSES = {
  ultra: { label: 'Ultra gran angular 0,5×', hfov: 106 },
  wide: { label: 'Principal 1×', hfov: 70 },
  tele: { label: 'Teleobjetivo 4×', hfov: 20 },
  front: { label: 'Frontal (selfie)', hfov: 78 },
};

// ── Núcleo: detector sobre fotogramas de luminancia ──
export class ShotDetector {
  constructor(opts = {}) {
    this.cfg = {
      targetDir: 'right', // hacia dónde sale la bola en la imagen
      minBallR: 2.5, maxBallR: 40,
      postFrames: 4,
      absentFrames: 2,
      estimateHLA: false,
      hfov: 106,
      ...opts,
    };
    this.reset();
  }
  reset() {
    this.state = 'searching';
    this.ball = null; // {x,y,r,luma,contrast}
    this.ring = [];
    this.stableCount = 0;
    this.absentCount = 0;
    this.post = [];
    this.impactIdx = -1;
    this.cooldownUntil = 0;
    this.searchHint = null;
    this.lastShot = null;
  }
  setSearchHint(x, y) { this.searchHint = { x, y }; this.state = 'searching'; this.ball = null; this.stableCount = 0; }

  // frame: { w, h, luma: Uint8Array, t (s), rgba? }
  push(frame) {
    const ring = this.ring;
    ring.push(frame);
    if (ring.length > this.cfg.absentFrames + 7) ring.shift();
    const st = this.state;
    if (st === 'cooldown') {
      if (frame.t > this.cooldownUntil) { this.state = 'searching'; this.ball = null; this.stableCount = 0; }
      return { state: this.state };
    }
    if (st === 'searching') {
      const b = this.findBall(frame, this.searchHint || this.lastBallPos);
      if (b) {
        if (this.cand && Math.hypot(b.x - this.cand.x, b.y - this.cand.y) < Math.max(1.5, b.r * 0.25)) {
          this.stableCount++;
          // promedio para refinar
          this.cand = { x: this.cand.x * 0.7 + b.x * 0.3, y: this.cand.y * 0.7 + b.y * 0.3, r: this.cand.r * 0.7 + b.r * 0.3, luma: b.luma, contrast: b.contrast };
        } else { this.cand = b; this.stableCount = 0; }
        if (this.stableCount > 12) {
          this.ball = { ...this.cand };
          this.lastBallPos = { x: this.ball.x, y: this.ball.y };
          this.state = 'ready';
          this.absentCount = 0;
          return { state: 'ready', ball: this.ball, event: 'locked' };
        }
      } else { this.stableCount = 0; this.cand = null; }
      return { state: 'searching', cand: this.cand };
    }
    if (st === 'ready') {
      const pres = this.presence(frame, this.ball);
      if (pres < 0.32) this.absentCount++;
      else {
        this.absentCount = 0;
        // ligera adaptación a cambios de luz
      }
      const N = this.cfg.absentFrames;
      if (this.absentCount >= N) {
        // impacto: la bola ya no está desde el fotograma (actual − N + 1)
        this.state = 'tracking';
        this.impactIdx = ring.length - N;
        this.pre = ring.slice(0, ring.length - N);
        this.post = ring.slice(ring.length - N);
        return { state: 'tracking', event: 'impact' };
      }
      return { state: 'ready', presence: pres };
    }
    if (st === 'tracking') {
      this.post.push(frame);
      if (this.post.length >= this.cfg.postFrames + this.cfg.absentFrames) {
        const shot = this.analyze();
        this.state = 'cooldown';
        this.cooldownUntil = frame.t + 1.6;
        this.searchHint = null;
        this.lastShot = shot;
        return { state: 'cooldown', event: shot ? 'shot' : 'miss', shot };
      }
      return { state: 'tracking' };
    }
    return { state: this.state };
  }

  // Presencia de la bola: contraste dentro del círculo vs anillo exterior
  presence(f, b) {
    const { w, luma } = f;
    const r = b.r, r2 = r * 1.9;
    let sIn = 0, nIn = 0, sOut = 0, nOut = 0;
    const x0 = Math.max(0, Math.floor(b.x - r2)), x1 = Math.min(w - 1, Math.ceil(b.x + r2));
    const y0 = Math.max(0, Math.floor(b.y - r2)), y1 = Math.min(f.h - 1, Math.ceil(b.y + r2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - b.x, y - b.y);
      const v = luma[y * w + x];
      if (d < r * 0.75) { sIn += v; nIn++; }
      else if (d > r * 1.35 && d < r2) { sOut += v; nOut++; }
    }
    if (!nIn || !nOut) return 0;
    const c = sIn / nIn - sOut / nOut;
    return clamp(c / Math.max(b.contrast, 12), -1, 2);
  }

  // Búsqueda de una bola: blob brillante y circular
  findBall(f, hint) {
    const { w, h, luma } = f;
    let x0, x1, y0, y1;
    if (hint) {
      const R = Math.max(40, w * 0.06);
      x0 = Math.max(1, Math.floor(hint.x - R)); x1 = Math.min(w - 2, Math.ceil(hint.x + R));
      y0 = Math.max(1, Math.floor(hint.y - R)); y1 = Math.min(h - 2, Math.ceil(hint.y + R));
    } else {
      // zona por defecto: mitad inferior, banda central
      x0 = Math.floor(w * 0.08); x1 = Math.floor(w * 0.92); y0 = Math.floor(h * 0.45); y1 = Math.floor(h * 0.97);
    }
    // umbral adaptativo: percentil alto de la zona
    const hist = new Uint32Array(256);
    let n = 0;
    for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { hist[luma[y * w + x]]++; n++; }
    // valor "pico" (unas pocas muestras bastan: la bola ocupa muy poco de la zona)
    let acc = 0, pTop = 255;
    const need = Math.max(3, n * 0.0002);
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= need) { pTop = v; break; } }
    let med = 0; acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.5) { med = v; break; } }
    if (pTop - med < 45) return null;
    // umbral a media altura entre fondo y bola: el borde queda donde debe (radio correcto)
    const thr = Math.max(med + 38, Math.round((med + pTop) / 2));
    // componentes conexas (4-vecindad) con pila
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    const lab = new Int32Array(W * H);
    let best = null, label = 0;
    const stack = new Int32Array(W * H);
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      const li = yy * W + xx;
      if (lab[li]) continue;
      if (luma[(yy + y0) * w + xx + x0] < thr) { lab[li] = -1; continue; }
      label++;
      let sp = 0; stack[sp++] = li; lab[li] = label;
      let area = 0, sx = 0, sy = 0, minx = 1e9, maxx = -1, miny = 1e9, maxy = -1, sl = 0;
      while (sp) {
        const c = stack[--sp];
        const cx = c % W, cy = (c / W) | 0;
        area++; sx += cx; sy += cy; sl += luma[(cy + y0) * w + cx + x0];
        if (cx < minx) minx = cx; if (cx > maxx) maxx = cx; if (cy < miny) miny = cy; if (cy > maxy) maxy = cy;
        if (area > 6000) break;
        const nb = [c - 1, c + 1, c - W, c + W];
        for (let k = 0; k < 4; k++) {
          const q = nb[k];
          if (q < 0 || q >= W * H) continue;
          if (k === 0 && cx === 0) continue; if (k === 1 && cx === W - 1) continue;
          if (lab[q]) continue;
          if (luma[(((q / W) | 0) + y0) * w + (q % W) + x0] >= thr) { lab[q] = label; stack[sp++] = q; }
          else lab[q] = -1;
        }
      }
      const bw = maxx - minx + 1, bh = maxy - miny + 1;
      const r = (bw + bh) / 4;
      if (r < this.cfg.minBallR || r > this.cfg.maxBallR) continue;
      const aspect = bw / bh;
      if (aspect < 0.7 || aspect > 1.4) continue;
      const fill = area / (Math.PI * r * r);
      if (fill < 0.55 || fill > 1.25) continue;
      const cxw = sx / area + x0, cyw = sy / area + y0;
      let score = fill * 2 - Math.abs(1 - aspect) * 2 + (sl / area) / 255;
      if (hint) score -= Math.hypot(cxw - hint.x, cyw - hint.y) / (w * 0.05);
      if (!best || score > best.score) best = { x: cxw, y: cyw, r: Math.sqrt(area / Math.PI) * 0.75 + r * 0.25, score, luma: sl / area };
    }
    if (!best) return null;
    // contraste de referencia
    best.contrast = 1;
    const tmp = { ...best, contrast: 1 };
    let sIn = 0, nIn = 0, sOut = 0, nOut = 0;
    const r = best.r, r2 = r * 1.9;
    for (let y = Math.max(0, Math.floor(best.y - r2)); y <= Math.min(h - 1, best.y + r2); y++)
      for (let x = Math.max(0, Math.floor(best.x - r2)); x <= Math.min(w - 1, best.x + r2); x++) {
        const d = Math.hypot(x - best.x, y - best.y);
        const v = luma[y * w + x];
        if (d < r * 0.75) { sIn += v; nIn++; } else if (d > r * 1.35 && d < r2) { sOut += v; nOut++; }
      }
    tmp.contrast = nIn && nOut ? sIn / nIn - sOut / nOut : 40;
    if (tmp.contrast < 18) return null;
    return tmp;
  }

  // ── Análisis tras el impacto ──
  analyze() {
    const b = this.ball;
    const pre = this.pre;
    if (!pre || pre.length < 1) return null;
    // referencia: el fotograma más antiguo con bola (antes de que llegue el palo)
    const ref = pre[Math.max(0, pre.length - 3)] || pre[0];
    const lastWithBall = pre[pre.length - 1];
    const dir = this.cfg.targetDir === 'right' ? 1 : -1;
    const frames = this.post; // fotogramas desde el primero sin bola
    const { w, h } = ref;
    const detections = [];
    const ballThr = Math.max(b.luma * 0.62, 110);
    const prevPositions = [];
    for (let fi = 0; fi < frames.length; fi++) {
      const f = frames[fi];
      // máscara: diferencia con la referencia + brillo
      const x0 = dir > 0 ? Math.floor(b.x + b.r * 2.2) : 0;
      const x1 = dir > 0 ? w - 1 : Math.ceil(b.x - b.r * 2.2);
      const y0 = 0, y1 = Math.min(h - 1, Math.ceil(b.y + b.r * 3));
      const W = x1 - x0 + 1, H = y1 - y0 + 1;
      if (W < 4 || H < 4) continue;
      const mask = new Uint8Array(W * H);
      for (let y = y0; y <= y1; y++) {
        const ro = y * w;
        for (let x = x0; x <= x1; x++) {
          const v = f.luma[ro + x];
          if (v > ballThr && v - ref.luma[ro + x] > 28) {
            // cono de lanzamiento: entre −12° y 75°
            const dx = (x - b.x) * dir, dy = b.y - y;
            const ang = Math.atan2(dy, dx) * 57.3;
            if (ang > -12 && ang < 75) mask[(y - y0) * W + (x - x0)] = 1;
          }
        }
      }
      // componentes
      const blobs = components(mask, W, H, x0, y0, f.luma, w);
      const minA = Math.PI * b.r * b.r * 0.18, maxA = Math.PI * b.r * b.r * 14;
      let bestB = null;
      for (const bl of blobs) {
        if (bl.area < minA || bl.area > maxA) continue;
        // ancho de la estela ~ diámetro de bola
        if (bl.minor > b.r * 4 || bl.minor < b.r * 0.6) continue;
        const dx = (bl.x - b.x) * dir, dy = b.y - bl.y;
        const dist = Math.hypot(dx, dy);
        let score = -Math.abs(bl.minor - b.r * 2) / b.r;
        // consistencia con detecciones previas: progreso monotónico y alineado
        if (prevPositions.length) {
          const p = prevPositions[prevPositions.length - 1];
          const pd = Math.hypot((p.x - b.x) * dir, b.y - p.y);
          if (dist <= pd + b.r) continue;
          const a1 = Math.atan2(b.y - p.y, (p.x - b.x) * dir), a2 = Math.atan2(dy, dx);
          score -= Math.abs(a1 - a2) * 8;
        }
        score += Math.min(dist / (b.r * 10), 1);
        if (!bestB || score > bestB.score) bestB = { ...bl, score };
      }
      if (bestB) {
        detections.push({ x: bestB.x, y: bestB.y, t: f.t, minor: bestB.minor, major: bestB.major, angle: bestB.angle, fi });
        prevPositions.push(bestB);
      }
    }
    const mmPerPx = BALL_R_MM / b.r;
    // ¿Bola recolocada a mano? (aparece quieta en otro sitio en los últimos fotogramas)
    if (detections.length <= 1) {
      const last = frames[frames.length - 1];
      const still = this.findBall(last, detections[0] || null);
      if (still && (!detections[0] || Math.hypot(still.x - detections[0].x, still.y - detections[0].y) < b.r * 1.5)) {
        return { ok: false, relocated: true, reason: 'Bola recolocada', ball: b, refFrame: ref, frames: this.post };
      }
    }
    const tImpactLo = lastWithBall.t, tImpactHi = this.post[0].t;
    const fps = 1 / Math.max(1e-3, (this.post[this.post.length - 1].t - this.post[0].t) / (this.post.length - 1));
    if (!detections.length) return { ok: false, reason: 'No se encontró la bola tras el impacto', ball: b, fps, refFrame: ref, frames: this.post };
    let vx, vy, conf, t0;
    if (detections.length >= 2) {
      // regresión lineal posición vs tiempo (incluye el origen con peso bajo)
      const pts = detections.map((d) => ({ t: d.t, x: (d.x - b.x) * dir, y: b.y - d.y }));
      const fit = (key) => {
        const n = pts.length;
        const mt = pts.reduce((s, p) => s + p.t, 0) / n;
        const mv = pts.reduce((s, p) => s + p[key], 0) / n;
        let num = 0, den = 0;
        for (const p of pts) { num += (p.t - mt) * (p[key] - mv); den += (p.t - mt) ** 2; }
        const slope = num / (den || 1e-9);
        return { slope, icpt: mv - slope * mt };
      };
      const fx = fit('x'), fy = fit('y');
      vx = fx.slope; vy = fy.slope;
      // tiempo de impacto estimado: cuando la recta pasa por el origen
      t0 = -fx.icpt / (fx.slope || 1);
      // ángulo: mezcla de la dirección desde el origen (robusta) y la de la recta
      const angOrigin = Math.atan2(pts[pts.length - 1].y, pts[pts.length - 1].x);
      const angFit = Math.atan2(vy, vx);
      const ang = angFit * 0.6 + angOrigin * 0.4;
      const sp = Math.hypot(vx, vy);
      vx = Math.cos(ang) * sp; vy = Math.sin(ang) * sp;
      const plausible = t0 > tImpactLo - 0.03 && t0 < tImpactHi + 0.01;
      conf = clamp(0.55 + 0.15 * detections.length - (plausible ? 0 : 0.3), 0.2, 0.95);
    } else {
      const d = detections[0];
      const dx = (d.x - b.x) * dir, dy = b.y - d.y;
      t0 = (tImpactLo + tImpactHi) / 2 - (tImpactHi - tImpactLo) * 0.0;
      const dt = Math.max(d.t - t0, 1e-3);
      vx = dx / dt; vy = dy / dt;
      conf = 0.3;
    }
    const speedPx = Math.hypot(vx, vy);
    let ballSpeed = (speedPx * mmPerPx) / 1000; // m/s en el plano de la imagen
    const vla = Math.atan2(vy, vx) * 57.2958;
    // Dirección horizontal (experimental): variación del tamaño aparente
    let hla = 0;
    if (this.cfg.estimateHLA && detections.length >= 2) {
      const fpx = (w / 2) / Math.tan((this.cfg.hfov * Math.PI) / 360);
      const Z0 = (fpx * BALL_R_MM) / b.r;
      const last = detections[detections.length - 1];
      const rLast = last.minor / 2;
      const Z1 = (fpx * BALL_R_MM) / Math.max(rLast, 0.5);
      const X1 = ((last.x - b.x) * dir * Z1) / fpx;
      // hacia la cámara (Z menor) → sale "hacia" el fotógrafo
      hla = clamp((Math.atan2(Z0 - Z1, X1) * 57.3) * 0.5, -12, 12);
      // la componente fuera del plano aumenta la velocidad real
      ballSpeed /= Math.cos(hla / 57.3);
    }
    return {
      ok: true,
      ballSpeed, vla, hla, confidence: conf,
      detections, ball: b, mmPerPx, fps, t0,
      refFrame: ref, frames: this.post,
    };
  }
}

// Componentes conexas sobre una máscara, con momentos para orientación
function components(mask, W, H, ox, oy) {
  const lab = new Int32Array(W * H);
  const out = [];
  const stack = new Int32Array(W * H);
  let label = 0;
  for (let i = 0; i < W * H; i++) {
    if (!mask[i] || lab[i]) continue;
    label++;
    let sp = 0; stack[sp++] = i; lab[i] = label;
    let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    while (sp) {
      const c = stack[--sp];
      const x = c % W, y = (c / W) | 0;
      n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (n > 20000) break;
      if (x > 0 && mask[c - 1] && !lab[c - 1]) { lab[c - 1] = label; stack[sp++] = c - 1; }
      if (x < W - 1 && mask[c + 1] && !lab[c + 1]) { lab[c + 1] = label; stack[sp++] = c + 1; }
      if (y > 0 && mask[c - W] && !lab[c - W]) { lab[c - W] = label; stack[sp++] = c - W; }
      if (y < H - 1 && mask[c + W] && !lab[c + W]) { lab[c + W] = label; stack[sp++] = c + W; }
    }
    if (n < 3) continue;
    const mx = sx / n, my = sy / n;
    const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy;
    const l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
    out.push({
      x: mx + ox, y: my + oy, area: n,
      major: Math.sqrt(Math.max(l1, 0)) * 4, minor: Math.sqrt(Math.max(l2, 0)) * 4,
      angle: 0.5 * Math.atan2(2 * cxy, cxx - cyy),
    });
  }
  return out;
}

// ── Conversión RGBA → luminancia ──
export function toLuma(rgba, w, h, out) {
  const n = w * h;
  const L = out && out.length === n ? out : new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) L[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return L;
}

// ═════════════════════════════════════════════════════════════
//  Fuente en vivo: cámara del iPhone
// ═════════════════════════════════════════════════════════════
export class LiveTracker {
  constructor(video, opts = {}) {
    this.video = video;
    this.detector = new ShotDetector(opts.detector);
    this.workW = opts.workW || 960;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.onUpdate = opts.onUpdate || (() => {});
    this.onShot = opts.onShot || (() => {});
    this.running = false;
    this.fpsMeas = 0;
    this._last = 0;
    this.frameCount = 0;
  }

  static async listCameras() {
    if (FAKE) return fakeEnumerate();
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      return devs.filter((d) => d.kind === 'videoinput');
    } catch { return []; }
  }

  async start({ deviceId, facing = 'environment', fps = 60, height = 1080 } = {}) {
    this.stop();
    const constraints = {
      audio: false,
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing }),
        frameRate: { ideal: fps, min: 24 },
        height: { ideal: height },
        width: { ideal: Math.round((height * 16) / 9) },
        resizeMode: 'none',
      },
    };
    let stream;
    if (FAKE) stream = fakeStream(deviceId);
    else try { stream = await navigator.mediaDevices.getUserMedia(constraints); }
    catch (e) {
      // reintentar con restricciones mínimas
      stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing }, audio: false });
    }
    this.stream = stream;
    const track = stream.getVideoTracks()[0];
    this.track = track;
    // Intentar subir FPS si la cámara lo permite
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.frameRate && caps.frameRate.max) {
        await track.applyConstraints({ frameRate: { ideal: Math.min(fps, caps.frameRate.max) } });
      }
    } catch {}
    this.settings = track.getSettings ? track.getSettings() : {};
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
    this.running = true;
    this.loop();
    return this.settings;
  }

  stop() {
    this.running = false;
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
    if (this.video) this.video.srcObject = null;
  }

  async setTorch(on) {
    try { await this.track.applyConstraints({ advanced: [{ torch: on }] }); return true; } catch { return false; }
  }
  async setZoom(z) {
    try { await this.track.applyConstraints({ advanced: [{ zoom: z }] }); return true; } catch { return false; }
  }

  loop() {
    const v = this.video;
    const useRVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const step = (now, meta) => {
      if (!this.running) return;
      const t = meta && meta.mediaTime != null ? (meta.captureTime ? meta.captureTime / 1000 : meta.mediaTime) : now / 1000;
      this.processFrame(t);
      if (useRVFC) v.requestVideoFrameCallback(step);
      else requestAnimationFrame((n) => step(n));
    };
    if (useRVFC) v.requestVideoFrameCallback(step);
    else requestAnimationFrame((n) => step(n));
  }

  processFrame(t) {
    const v = this.video;
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return;
    const scale = Math.min(1, this.workW / vw);
    const w = Math.round(vw * scale), h = Math.round(vh * scale);
    if (this.canvas.width !== w) { this.canvas.width = w; this.canvas.height = h; }
    this.ctx.drawImage(v, 0, 0, w, h);
    const img = this.ctx.getImageData(0, 0, w, h);
    const luma = toLuma(img.data, w, h);
    const frame = { w, h, luma, t, scale };
    // estadísticas para la preparación: luz media y movimiento en la imagen
    {
      let sum = 0, mot = 0, n = 0;
      const prev = this._prevLuma;
      for (let i = 0; i < luma.length; i += 97) { sum += luma[i]; if (prev && prev.length === luma.length) mot += Math.abs(luma[i] - prev[i]); n++; }
      this.stats = { meanLuma: sum / n, motion: prev ? mot / n : 0 };
      this._prevLuma = luma;
    }
    // conservar color de algunos fotogramas para la repetición
    if (this.detector.state !== 'searching') frame.rgba = img;
    // FPS medido
    if (this._last) {
      const dt = t - this._last;
      if (dt > 0 && dt < 0.5) this.fpsMeas = this.fpsMeas ? this.fpsMeas * 0.93 + (1 / dt) * 0.07 : 1 / dt;
    }
    this._last = t;
    this.frameCount++;
    const res = this.detector.push(frame);
    res.fps = this.fpsMeas;
    res.w = w; res.h = h; res.scale = scale;
    this.onUpdate(res);
    if (res.event === 'shot' || res.event === 'miss') this.onShot(res.shot, res);
  }

  // coordenadas de pantalla del vídeo → coordenadas de trabajo
  tapToWork(px, py, rect) {
    const v = this.video;
    const vw = v.videoWidth, vh = v.videoHeight;
    // object-fit: contain
    const s = Math.min(rect.width / vw, rect.height / vh);
    const dw = vw * s, dh = vh * s;
    const ox = (rect.width - dw) / 2, oy = (rect.height - dh) / 2;
    const vx = (px - ox) / s, vy = (py - oy) / s;
    const k = this.canvas.width / vw;
    return { x: vx * k, y: vy * k };
  }
  workToScreen(x, y, rect) {
    const v = this.video;
    const vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.min(rect.width / vw, rect.height / vh);
    const dw = vw * s, dh = vh * s;
    const ox = (rect.width - dw) / 2, oy = (rect.height - dh) / 2;
    const k = vw / this.canvas.width;
    return { x: ox + x * k * s, y: oy + y * k * s, s: k * s };
  }
}

// ═════════════════════════════════════════════════════════════
//  Fuente desde vídeo a cámara lenta (más preciso: 120/240 fps)
// ═════════════════════════════════════════════════════════════
export class VideoFileAnalyzer {
  constructor(video, opts = {}) {
    this.video = video;
    this.workW = opts.workW || 1280;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }
  async load(file) {
    const v = this.video;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(file);
    v.src = this.url;
    v.muted = true; v.playsInline = true;
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
    // Safari necesita un play() para pintar fotogramas
    try { await v.play(); v.pause(); } catch {}
    this.duration = v.duration;
    return { w: v.videoWidth, h: v.videoHeight, duration: v.duration };
  }
  // Mide la cadencia real de fotogramas reproduciendo un tramo lento
  async measureFps() {
    const v = this.video;
    if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return null;
    return new Promise((res) => {
      const times = [];
      const start = v.currentTime;
      v.playbackRate = 0.25;
      const cb = (now, meta) => {
        times.push(meta.mediaTime);
        if (times.length < 30 && !v.paused) v.requestVideoFrameCallback(cb);
        else finish();
      };
      const finish = () => {
        v.pause(); v.playbackRate = 1; v.currentTime = start;
        const d = [];
        for (let i = 1; i < times.length; i++) { const x = times[i] - times[i - 1]; if (x > 0) d.push(x); }
        d.sort((a, b) => a - b);
        const med = d[Math.floor(d.length / 2)];
        res(med ? 1 / med : null);
      };
      v.requestVideoFrameCallback(cb);
      v.play().catch(() => res(null));
      setTimeout(() => { if (times.length < 30) finish(); }, 4000);
    });
  }
  async seek(t) {
    const v = this.video;
    await new Promise((res) => {
      const done = () => { v.removeEventListener('seeked', done); res(); };
      v.addEventListener('seeked', done);
      v.currentTime = clamp(t, 0, this.duration - 0.001);
    });
    // esperar a que el fotograma esté pintado
    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
      await new Promise((res) => { let ok = false; v.requestVideoFrameCallback(() => { ok = true; res(); }); setTimeout(() => !ok && res(), 120); });
    }
  }
  grab(tReal) {
    const v = this.video;
    const vw = v.videoWidth, vh = v.videoHeight;
    const scale = Math.min(1, this.workW / vw);
    const w = Math.round(vw * scale), h = Math.round(vh * scale);
    if (this.canvas.width !== w) { this.canvas.width = w; this.canvas.height = h; }
    this.ctx.drawImage(v, 0, 0, w, h);
    const img = this.ctx.getImageData(0, 0, w, h);
    return { w, h, luma: toLuma(img.data, w, h), t: tReal, rgba: img };
  }
  // Analiza desde tStart con la bola en (bx,by) en coords de trabajo
  // fps: fotogramas reales capturados por segundo · timeScale: tiempo real por segundo de vídeo
  async analyze({ tStart, ball, fileFps = 30, recFps = 240, targetDir = 'right', maxFrames = 60, onProgress }) {
    const fps = recFps;
    const det = new ShotDetector({ targetDir, postFrames: Math.round(clamp(fps / 20, 4, 14)), absentFrames: Math.round(clamp(fps / 40, 2, 6)) });
    const dtVideo = 1 / fileFps; // paso entre fotogramas en el reloj del archivo
    const timeScale = fileFps / recFps; // segundos reales por segundo de archivo
    let t = tStart;
    for (let i = 0; i < maxFrames; i++) {
      await this.seek(t);
      const realT = (t - tStart) * timeScale;
      void fps;
      const f = this.grab(realT);
      if (i === 0) {
        det.setSearchHint(ball.x, ball.y);
        const b = det.findBall(f, ball);
        if (!b) return { ok: false, reason: 'No se detecta la bola en el punto marcado' };
        det.ball = b; det.state = 'ready'; det.ring = [f];
        t += dtVideo;
        continue;
      }
      const r = det.push(f);
      if (onProgress) onProgress(i / maxFrames, r.state);
      if (r.event === 'shot' || r.event === 'miss') return r.shot || { ok: false, reason: 'Sin trayectoria' };
      t += dtVideo;
    }
    return { ok: false, reason: 'No se detectó el impacto en el tramo analizado' };
  }
  // Análisis manual: dos posiciones marcadas a mano en dos tiempos
  static manual({ ball, p1, p2, t1, t2, targetDir = 'right' }) {
    const dir = targetDir === 'right' ? 1 : -1;
    const mmPerPx = BALL_R_MM / ball.r;
    const dx = (p2.x - p1.x) * dir, dy = p1.y - p2.y;
    const dt = t2 - t1;
    const speed = (Math.hypot(dx, dy) * mmPerPx) / 1000 / dt;
    const vla = Math.atan2(dy, dx) * 57.2958;
    return { ok: true, ballSpeed: speed, vla, hla: 0, confidence: 0.9, manual: true };
  }
}

// ═════════════════════════════════════════════════════════════
//  Detector de impacto por sonido (refuerzo opcional)
// ═════════════════════════════════════════════════════════════
export class ImpactListener {
  constructor(onImpact) { this.onImpact = onImpact; this.level = 0; }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    this.ac = ac;
    const src = ac.createMediaStreamSource(this.stream);
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const an = ac.createAnalyser(); an.fftSize = 512;
    src.connect(hp); hp.connect(an);
    const buf = new Float32Array(an.fftSize);
    let floor = 0.01, last = 0;
    const tick = () => {
      if (!this.ac) return;
      an.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
      this.level = peak;
      const now = performance.now();
      if (peak > floor * 9 && peak > 0.08 && now - last > 1200) { last = now; this.onImpact && this.onImpact(now / 1000, peak); }
      floor = floor * 0.995 + peak * 0.005;
      requestAnimationFrame(tick);
    };
    tick();
  }
  stop() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ac) this.ac.close();
    this.ac = null;
  }
}
