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
// Lo que el detector aprende de la cámara durante la sesión (tiempo de exposición)
export const LEARN = { exposure: 0, n: 0 };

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
      const b = this.findBall(frame, this.searchHint || this.cfg.zone || this.lastBallPos);
      if (b) {
        if (this.cand && Math.hypot(b.x - this.cand.x, b.y - this.cand.y) < Math.max(1.5, b.r * 0.25)) {
          this.stableCount++;
          // promedio para refinar
          this.cand = { x: this.cand.x * 0.7 + b.x * 0.3, y: this.cand.y * 0.7 + b.y * 0.3, r: this.cand.r * 0.7 + b.r * 0.3, luma: b.luma, contrast: b.contrast, bg: b.bg, satFrac: (this.cand.satFrac ?? b.satFrac ?? 0) * 0.7 + (b.satFrac ?? 0) * 0.3 };
        } else { this.cand = b; this.stableCount = 0; }
        if (this.stableCount > 12) {
          this.ball = { ...this.cand };
          this._odd = null;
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
      frame.pres = pres;
      if (pres < 0.32) this.absentCount++;
      else {
        this.absentCount = 0;
        // mientras espera: seguir midiendo la bola y promediar (radio sub-píxel = escala mm/px más precisa)
        // (desde 0,55: si el radio se fijó mal, la presencia sale baja y hay que poder corregirlo)
        if (pres > 0.55 && (this._refineN = (this._refineN || 0) + 1) % 3 === 0) {
          const m = this.measureBall(frame, this.ball.x, this.ball.y, this.ball.r);
          if (m && !m.attached && pres > 0.85 && Math.abs(m.r - this.ball.r) < this.ball.r * 0.12 && Math.hypot(m.x - this.ball.x, m.y - this.ball.y) < this.ball.r * 0.3) {
            const k = 0.08;
            this.ball.r += (m.r - this.ball.r) * k;
            this.ball.x += (m.x - this.ball.x) * k; this.ball.y += (m.y - this.ball.y) * k;
            if (m.contrast > 0) this.ball.contrast += (m.contrast - this.ball.contrast) * k;
            this.ball.samples = (this.ball.samples || 13) + 1;
            this._odd = null;
          } else if (m && !m.attached && Math.abs(m.r - this.ball.r) < this.ball.r * 0.4 && Math.hypot(m.x - this.ball.x, m.y - this.ball.y) < this.ball.r * 0.8) {
            // la primera medida pudo salir mal (palo apoyado pegado a la bola al fijarla):
            // si 6 medidas seguidas coinciden entre sí y no con la fijada, mandan ellas
            const o = (this._odd ||= []);
            o.push(m);
            if (o.length >= 6) {
              const rs = o.map((q) => q.r).sort((p2, q2) => p2 - q2), rm = rs[rs.length >> 1];
              if (rs[rs.length - 1] - rs[0] < rm * 0.08) {
                this.ball.r = rm;
                this.ball.x = o.reduce((a2, q) => a2 + q.x, 0) / o.length; this.ball.y = o.reduce((a2, q) => a2 + q.y, 0) / o.length;
                const cs = o.map((q) => q.contrast).filter((c) => c > 0); if (cs.length) this.ball.contrast = cs.reduce((a2, c) => a2 + c, 0) / cs.length;
                this.ball.samples = 13; this.ball.out0 = null;
              }
              this._odd = null;
            }
          }
        }
      }
      const N = this.cfg.absentFrames;
      // (antes, sin "armar", la bola que desaparecía se ignoraba: los golpes dados enseguida
      // de colocar la bola se perdían en silencio. Ahora SIEMPRE se analiza; mover la bola
      // con la mano o el palo lo descartan las reglas físicas: nada va a más de 10 m/s)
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
        const quiet = !shot || shot.relocated || (shot.rejected && !shot.fast && !shot.loud);
        if (quiet) {
          // nada rápido: la bola solo se tapó (palo apoyado, sombra, pie) o se movió.
          // Si sigue en su sitio, volver a "lista" al momento; si no, buscarla ya (sin pausa:
          // el golpe de verdad puede llegar medio segundo después)
          const lastF = this.post[this.post.length - 1];
          if (this.presence(lastF, this.ball) >= 0.55) {
            this.state = 'ready'; this.absentCount = 0; this.post = [];
            return { state: 'ready', event: 'covered', shot };
          }
          this.state = 'cooldown'; this.cooldownUntil = frame.t + 0.2;
          this.searchHint = { x: this.ball.x, y: this.ball.y };
          this.lastShot = shot;
          return { state: 'cooldown', event: 'miss', shot };
        }
        // lo que sigue en la zona sin la bola son objetos fijos (marcas, tees, montón de bolas…)
        if (shot && shot.ok) {
          const lastF = this.post[this.post.length - 1];
          const fb = this.findBall(lastF, this.cfg.zone || { x: this.ball.x, y: this.ball.y }, { all: true, noFixtures: true });
          const fx = fb ? [fb, ...(fb.others || [])] : [];
          this.fixtures = [...(this.fixtures || []), ...fx.map((o) => ({ x: o.x, y: o.y, r: o.r }))].slice(-12);
        }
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
    const out = sOut / nOut;
    const c = sIn / nIn - out;
    // sombra del jugador o exposición automática: todo se oscurece en la misma proporción.
    // Se compara con el contraste esperado a esa luz (solo al oscurecer: un palo claro en el
    // anillo no debe hacer que la bola "siga" estando)
    if (b.out0 == null) b.out0 = Math.max(8, out);
    const gain = clamp(out / b.out0, 0.25, 1);
    return clamp(c / Math.max(b.contrast * gain, 12 * gain, 6), -1, 2);
  }

  // ── Búsqueda de la bola quieta ──
  // Umbral LOCAL (respecto al entorno inmediato): funciona con sombras, luz
  // desigual y fondos claros u oscuros. Después se filtra por forma, tamaño,
  // blancura y contraste, y se descartan montones de bolas.
  findBall(f, hint, opts = {}) {
    const { w, h, luma } = f;
    const rgb = f.rgba ? f.rgba.data : null;
    const expR = opts.expR || this.cfg.expR || null; // radio esperado (de la marca guardada)
    let x0, x1, y0, y1;
    const ZN = this.cfg.hitZoneN; // zona de golpeo normalizada (0–1) dibujada en la preparación
    const Z = opts.anywhere ? null : ZN ? { x0: ZN.x0 * w, x1: ZN.x1 * w, y0: ZN.y0 * h, y1: ZN.y1 * h } : this.cfg.hitZone || null;
    if (Z) {
      const pad = (expR || 6) * 1.2;
      x0 = Math.floor(Z.x0 - pad); x1 = Math.ceil(Z.x1 + pad); y0 = Math.floor(Z.y0 - pad); y1 = Math.ceil(Z.y1 + pad);
    } else if (hint) {
      const R = Math.max(48, (expR || 8) * 9, w * 0.05);
      x0 = Math.floor(hint.x - R); x1 = Math.ceil(hint.x + R); y0 = Math.floor(hint.y - R); y1 = Math.ceil(hint.y + R);
    } else {
      x0 = Math.floor(w * 0.04); x1 = Math.floor(w * 0.96); y0 = Math.floor(h * 0.3); y1 = Math.floor(h * 0.98);
    }
    const rb = Math.max(5, Math.round((expR || 7) * 2.6)); // radio del fondo local
    x0 = Math.max(rb + 1, x0); y0 = Math.max(rb + 1, y0); x1 = Math.min(w - rb - 2, x1); y1 = Math.min(h - rb - 2, y1);
    if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    // imagen integral del entorno (región ampliada)
    const ex0 = x0 - rb - 1, ey0 = y0 - rb - 1, ex1 = x1 + rb + 1, ey1 = y1 + rb + 1;
    const EW = ex1 - ex0 + 1, EH = ey1 - ey0 + 1;
    const I = new Float64Array((EW + 1) * (EH + 1));
    for (let y = 0; y < EH; y++) {
      let row = 0;
      const ro = (y + ey0) * w + ex0;
      for (let x = 0; x < EW; x++) { row += luma[ro + x]; I[(y + 1) * (EW + 1) + x + 1] = I[y * (EW + 1) + x + 1] + row; }
    }
    const boxMean = (x, y) => {
      const a = x - ex0 - rb, b = y - ey0 - rb, c = x - ex0 + rb + 1, d = y - ey0 + rb + 1;
      return (I[d * (EW + 1) + c] - I[b * (EW + 1) + c] - I[d * (EW + 1) + a] + I[b * (EW + 1) + a]) / ((2 * rb + 1) ** 2);
    };
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    const mask = new Uint8Array(W * H);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const v = luma[y * w + x];
      // (sin mínimo absoluto alto: con la sombra del jugador encima la bola baja a ~75)
      if (v < 34) continue;
      const m = boxMean(x, y);
      if (v - m > Math.max(14, Math.min(0.16 * (255 - m), 0.5 * m))) mask[(y - y0) * W + (x - x0)] = 1;
    }
    const k = Math.max(1, Math.round((expR || 6) * 0.4));
    const comps = blobs(openMask(mask, W, H, k), W, H, x0, y0, luma, w, rgb);
    const minR = expR ? expR * 0.55 : this.cfg.minBallR;
    let maxR = expR ? expR * 1.8 : this.cfg.maxBallR;
    if (Z) maxR = Math.min(maxR, Math.max(6, Math.min(Z.x1 - Z.x0, Z.y1 - Z.y0) * 0.45));
    const cands = [];
    for (let c of comps) {
      let bw = c.maxx - c.minx + 1, bh = c.maxy - c.miny + 1;
      // bola pegada a algo por DEBAJO (tee, sombra, mata de hierba): quedarse con la parte de arriba
      if (bh > bw * 1.45 && bw / 2 >= minR && bw / 2 <= maxR) {
        const r2 = bw / 2;
        c = { ...c, x: (c.minx + c.maxx) / 2, y: c.miny + r2, area: Math.PI * r2 * r2 * 0.92, maxy: Math.round(c.miny + bw - 1) };
        bh = bw;
      } else if (bw > bh * 1.45 && bh / 2 >= minR && bh / 2 <= maxR) {
        // bola pegada al palo apoyado detrás (address): la bola es el extremo del lado del objetivo
        const r2 = bh / 2, right = this.cfg.targetDir === 'right';
        const cx = right ? c.maxx - r2 + 0.5 : c.minx + r2 - 0.5;
        c = { ...c, x: cx, y: (c.miny + c.maxy) / 2, area: Math.PI * r2 * r2 * 0.92, minx: Math.round(cx - r2), maxx: Math.round(cx + r2), glued: true };
        bw = bh;
      }
      const rBox = (bw + bh) / 4, rA = Math.sqrt(c.area / Math.PI);
      if (rA < minR || rA > maxR) continue;
      const aspect = bw / bh;
      if (aspect < 0.68 || aspect > 1.47) continue;
      const fill = c.area / (Math.PI * rBox * rBox);
      if (fill < 0.55 || fill > 1.3) continue;
      if (c.chroma > 0.28) continue; // no es blanca (hierba, flores, ropa de color)
      if (Z && (c.x < Z.x0 || c.x > Z.x1 || c.y < Z.y0 || c.y > Z.y1)) continue; // fuera de la zona de golpeo
      // objeto fijo conocido (no es una bola nueva)
      if (!opts.noFixtures && this.fixtures && this.fixtures.some((o) => Math.abs(o.x - c.x) < o.r * 0.6 && Math.abs(o.y - c.y) < o.r * 0.6 && Math.abs(o.r - rA) < o.r * 0.35)) continue;
      cands.push({ ...c, rA, aspect, fill });
    }
    if (!cands.length) return null;
    // medir contraste y radio fino de cada candidata
    const out = [];
    for (const c of cands) {
      let m = this.measureBall(f, c.x, c.y, c.rA);
      // la máscara puede quedarse corta (bola en sombra, mitad de abajo oscura): volver a medir
      // con el radio encontrado hasta que no cambie
      for (let it = 0; it < 2 && m && Math.abs(m.r - c.rA) > c.rA * 0.04; it++) {
        const m2 = this.measureBall(f, m.x, m.y, m.r);
        if (!m2) break;
        const done = Math.abs(m2.r - m.r) < m.r * 0.04;
        m = m2;
        if (done) break;
      }
      if (!m || m.contrast < 18) continue;
      const rd = this.roundness(f, m.x, m.y, m.r, m.bg, m.peak);
      if (!rd.ok) continue; // zapatilla, rama, reflejo… no es un círculo aislado
      m.round = rd;
      // ¿montón de bolas? (otra candidata parecida muy cerca)
      const neighbours = cands.filter((o) => o !== c && Math.hypot(o.x - c.x, o.y - c.y) < c.rA * 5 && Math.abs(o.rA - c.rA) < c.rA * 0.5).length;
      let score = c.fill * 1.5 - Math.abs(1 - c.aspect) * 2 + Math.min(m.contrast, 120) / 60 - c.chroma * 3 - neighbours * 2.5 - m.round.cv * 5 - m.round.open * 0.6;
      if (expR) score -= Math.abs(m.r - expR) / expR * 3;
      if (hint) score -= Math.hypot(m.x - hint.x, m.y - hint.y) / Math.max(12, (expR || 7) * 3);
      else if (!Z) score -= Math.abs(m.x / w - 0.33) * 1.5 + Math.abs(m.y / h - 0.75) * 1.0; // zona típica sin marca
      out.push({ ...m, score, luma: m.peak, neighbours });
    }
    if (!out.length) return null;
    out.sort((a, b) => b.score - a.score);
    const best = out[0];
    if (opts.all) best.others = out.slice(1, 6);
    return best;
  }

  // Borde de la bola con precisión sub-píxel en 24 rayos (umbral a media altura POR RAYO: la bola
  // está más oscura abajo) y círculo por mínimos cuadrados (Kåsa). Sin el sector de abajo.
  fitCircleEdge(f, cx, cy, r0, bg) {
    const { w, h, luma } = f;
    const samp = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      if (xi < 0 || yi < 0 || xi >= w - 1 || yi >= h - 1) return -1;
      const fx = x - xi, fy = y - yi, o = yi * w + xi;
      return (luma[o] * (1 - fx) + luma[o + 1] * fx) * (1 - fy) + (luma[o + w] * (1 - fx) + luma[o + w + 1] * fx) * fy;
    };
    const pts = [];
    const N = 24;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      if (sa > 0.45) continue; // hacia abajo
      let inner = -1;
      for (let d = 0.15 * r0; d <= 0.65 * r0; d += 0.5) inner = Math.max(inner, samp(cx + ca * d, cy + sa * d));
      if (inner < 0 || inner - bg < 12) continue;
      const thr = (inner + bg) / 2;
      let pd = 0.45 * r0, pv = samp(cx + ca * pd, cy + sa * pd);
      for (let d = pd + 0.25; d <= 1.9 * r0; d += 0.25) {
        const v = samp(cx + ca * d, cy + sa * d);
        if (v < 0) break;
        if (v < thr) { const tt = (pv - thr) / Math.max(1e-6, pv - v); const de = pd + (d - pd) * tt; pts.push([cx + ca * de, cy + sa * de]); break; }
        pv = v; pd = d;
      }
    }
    if (pts.length < 10) return null;
    // Kåsa: x² + y² + D x + E y + F = 0
    let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0;
    const n = pts.length;
    for (const [x0, y0] of pts) {
      const x = x0 - cx, y = y0 - cy, z = x * x + y * y;
      sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z;
    }
    // [sxx sxy sx; sxy syy sy; sx sy n] · [D E F] = −[sxz syz sz]
    const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], B = [-sxz, -syz, -sz];
    const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const dA = det3(A);
    if (Math.abs(dA) < 1e-9) return null;
    const col = (j) => A.map((row, i) => row.map((v, k) => (k === j ? B[i] : v)));
    const Dd = det3(col(0)) / dA, Ee = det3(col(1)) / dA, Ff = det3(col(2)) / dA;
    const xc = -Dd / 2, yc = -Ee / 2, R2 = xc * xc + yc * yc - Ff;
    if (!(R2 > 0)) return null;
    const R = Math.sqrt(R2);
    let e2 = 0;
    for (const [x0, y0] of pts) e2 += (Math.hypot(x0 - cx - xc, y0 - cy - yc) - R) ** 2;
    const rms = Math.sqrt(e2 / n);
    if (rms > Math.max(0.35, R * 0.12)) return null;
    return { x: cx + xc, y: cy + yc, r: R, n, rms };
  }

  // ¿Es un CÍRCULO AISLADO? Desde el centro, en 16 direcciones, el borde debe estar a la
  // misma distancia (como un círculo) y más allá debe haber fondo oscuro (no una zapatilla
  // o una rama que siguen siendo claras).
  roundness(f, cx, cy, r, bg, peak) {
    const { w, h, luma } = f;
    const thr = bg + (peak - bg) * 0.3;
    const radii = [];
    let open = 0, darkOut = 0, checked = 0;
    const N = 16;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      // hacia abajo (y crece hacia abajo) puede haber un tee o la sombra: no cuenta
      if (sa > 0.75) continue;
      checked++;
      let edge = -1;
      for (let d = 0.4; d <= r * 2.2; d += 0.5) {
        const x = Math.round(cx + ca * d), y = Math.round(cy + sa * d);
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        if (luma[y * w + x] < thr) { edge = d; break; }
      }
      if (edge < 0) { open++; continue; }
      radii.push(edge);
      // más allá del borde (1,5–2 r): fondo, no más objeto claro
      let bright = 0, cnt = 0;
      for (let d = r * 1.5; d <= r * 2.1; d += 0.7) {
        const x = Math.round(cx + ca * d), y = Math.round(cy + sa * d);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        cnt++; if (luma[y * w + x] >= thr) bright++;
      }
      if (cnt && bright / cnt < 0.5) darkOut++;
    }
    if (radii.length < checked - 3) return { ok: false, cv: 1, open, darkOut };
    const mean = radii.reduce((a2, x) => a2 + x, 0) / radii.length;
    const sd = Math.sqrt(radii.reduce((a2, x) => a2 + (x - mean) ** 2, 0) / radii.length);
    const cv = sd / Math.max(mean, 0.5);
    // tolerancia algo mayor para bolas muy pequeñas (pocos píxeles)
    const cvMax = r < 4 ? 0.34 : r < 6 ? 0.27 : 0.22;
    const ok = open <= 2 && cv <= cvMax && darkOut >= checked - 3 && mean > r * 0.6 && mean < r * 1.45;
    return { ok, cv, open, darkOut, mean };
  }

  // Centro y radio finos: umbral a ~40% entre fondo (anillo) y pico (bola),
  // incluye la parte en sombra de la bola y deja el borde donde debe
  measureBall(f, cx, cy, r0) {
    const { w, h, luma } = f;
    const R = r0 * 2.2;
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(w - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(h - 1, Math.ceil(cy + R));
    const ring = [], inner = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      const v = luma[y * w + x];
      if (d > r0 * 1.45 && d < r0 * 2.1) ring.push(v);
      else if (d < r0 * 0.7) inner.push(v);
    }
    if (ring.length < 8 || inner.length < 3) return null;
    ring.sort((a, b) => a - b); inner.sort((a, b) => a - b);
    const bg = ring[Math.floor(ring.length * 0.5)];
    const peak = inner[Math.floor(inner.length * 0.85)];
    if (peak - bg < 15) return null;
    const thr = bg + (peak - bg) * 0.38;
    let n = 0, sx = 0, sy = 0, nUp = 0, sxUp = 0, nDn = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (Math.hypot(x - cx, y - cy) > r0 * 1.4) continue;
      const v = luma[y * w + x];
      if (v >= thr) {
        // cobertura parcial del píxel del borde (suaviza el área)
        const wgt = Math.min(1, (v - thr) / Math.max(6, (peak - bg) * 0.25) + 0.5);
        n += wgt; sx += x * wgt; sy += y * wgt;
        const dy = y - cy;
        if (dy < -0.5) { nUp += wgt; sxUp += x * wgt; } else if (dy > 0.5) nDn += wgt;
        else { nUp += wgt * 0.5; sxUp += x * wgt * 0.5; nDn += wgt * 0.5; }
      }
    }
    if (n < 4) return null;
    // algo claro pegado por DEBAJO (tee, reflejo en el suelo): medir con la mitad de arriba,
    // si no el radio sale grande y la velocidad baja
    const meanA = (a) => a.reduce((s2, x) => s2 + x, 0) / a.length;
    let out;
    const satFrac = inner.filter((v) => v >= 250).length / inner.length; // parte de la bola quemada (a 255)
    if (nUp >= 3 && nDn > nUp * 1.18) out = { x: sxUp / nUp, y: cy, r: Math.sqrt((2 * nUp) / Math.PI), contrast: meanA(inner) - meanA(ring), bg, peak, satFrac, attached: true };
    else out = { x: sx / n, y: sy / n, r: Math.sqrt(n / Math.PI), contrast: meanA(inner) - meanA(ring), bg, peak, satFrac };
    // borde sub-píxel + ajuste de círculo (ignora abajo: tee, sombra, hierba). Es la escala mm/px:
    // un 1 % de radio es un 1 % de velocidad
    if (!this.cfg.noEdgeFit) {
      for (let it = 0; it < 2; it++) {
        const fit = this.fitCircleEdge(f, out.x, out.y, out.r, bg);
        if (!fit || Math.abs(fit.r - out.r) > out.r * 0.5 || Math.hypot(fit.x - out.x, fit.y - out.y) > out.r * 0.6) break;
        out = { ...out, x: fit.x, y: fit.y, r: fit.r, edge: fit.n, edgeRms: fit.rms };
      }
    }
    return out;
  }

  // Velocidad (px/s) de la cabeza del palo en los fotogramas justo antes del impacto
  clubSpeed(pre, b, dir, sigma) {
    if (pre.length < 3) return 0;
    const ref = pre[0];
    const { w, h } = ref;
    const reach = b.r * 60; // ~1,3 m por detrás de la bola
    const pts = [];
    for (let k = Math.max(1, pre.length - 3); k < pre.length; k++) {
      const f = pre[k];
      const x0 = dir > 0 ? Math.max(0, Math.floor(b.x - reach)) : Math.floor(b.x + b.r);
      const x1 = dir > 0 ? Math.floor(b.x - b.r) : Math.min(w - 1, Math.ceil(b.x + reach));
      const y0 = Math.max(0, Math.floor(b.y - b.r * 14)), y1 = Math.min(h - 1, Math.ceil(b.y + b.r * 3));
      const W = x1 - x0 + 1, H = y1 - y0 + 1;
      if (W < 4 || H < 4) continue;
      const mask = new Uint8Array(W * H);
      const thr = Math.max(14, sigma * 4);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (Math.abs(f.luma[y * w + x] - ref.luma[y * w + x]) > thr) mask[(y - y0) * W + (x - x0)] = 1;
      const comps = blobs(mask, W, H, x0, y0, f.luma, w, null).filter((c) => c.area > b.r * b.r * 0.8 && c.maxy > b.y - b.r * 6);
      if (!comps.length) continue;
      // la parte más adelantada (más cerca de la bola) es la cabeza del palo
      const lead = comps.reduce((a, c) => ((dir > 0 ? c.maxx : -c.minx) > (dir > 0 ? a.maxx : -a.minx) ? c : a));
      pts.push({ t: f.t, x: dir > 0 ? lead.maxx : lead.minx, y: lead.maxy });
    }
    if (pts.length < 2) return 0;
    const a = pts[pts.length - 2], c = pts[pts.length - 1];
    const v = Math.hypot(c.x - a.x, c.y - a.y) / Math.max(1e-3, c.t - a.t);
    if (v <= b.r * 40) return 0; // solo si es un swing de verdad
    // instante en que la cabeza del palo llega a la bola
    const gap = Math.max(0, (b.x - c.x) * dir - b.r);
    this.clubImpactT = c.t + gap / v;
    return v;
  }

  // ── Análisis tras el impacto ──
  // La bola en vuelo es una ESTELA (desenfoque) menos brillante que la bola
  // quieta: se busca por diferencia con la imagen de antes del golpe. El palo
  // también se mueve, pero la bola siempre va por delante tras el impacto.
  analyze() {
    const r = this.analyzeDir();
    // ¿trípode al otro lado y la dirección de salida al revés? Sin esto no se leería NINGÚN
    // golpe. Si hacia el otro lado hay una bola en vuelo clarísima, era eso.
    if (r && !r.ok && r.rejected && !this.cfg.noFlip && ['nofly', 'single', 'weak', 'incoherent', 'club'].includes(r.code)) {
      const d0 = this.cfg.targetDir, d1 = d0 === 'right' ? 'left' : 'right';
      this.cfg.targetDir = d1;
      let f = null;
      try { f = this.analyzeDir(); } finally { this.cfg.targetDir = d0; }
      if (f && f.ok && f.detections.length >= 2 && f.confidence >= 0.7 && !f.sensitive) { f.flipped = d1; return f; }
    }
    return r;
  }
  analyzeDir() {
    const r = this.analyzeOnce({});
    // con poca luz la estela de la bola es tenue: segundo intento mucho más sensible
    // (promedia en una ventana del tamaño de la bola: el ruido baja ~5–9 veces, la estela no)
    if (r && !r.ok && r.rejected && ['nofly', 'single', 'club', 'incoherent', 'weak'].includes(r.code)) {
      const r2 = this.analyzeOnce({ sens: true });
      if (r2 && r2.ok) { r2.sensitive = true; r2.confidence = Math.min(r2.confidence, 0.85); return r2; }
    }
    return r;
  }

  analyzeOnce(opts = {}) {
    this.satFix = null;
    const b = this.ball;
    const pre = this.pre;
    if (!pre || pre.length < 1) return null;
    const ref = pre[Math.max(0, pre.length - 3)] || pre[0];
    const lastWithBall = pre[pre.length - 1];
    let safe = pre[0];
    for (let i = pre.length - 1; i >= 0; i--) if ((pre[i].pres ?? 1) >= 0.72) { safe = pre[i]; break; }
    const tSafe = safe.t;
    const dir = this.cfg.targetDir === 'right' ? 1 : -1;
    const frames = this.post;
    const { w, h } = ref;
    const contrastB = Math.max(30, b.contrast || 60);
    const D = b.r * 2;
    // ruido de la cámara: diferencia entre dos fotogramas quietos (mediana robusta)
    let sigma = 4;
    if (pre.length >= 2) {
      const A = pre[pre.length - 1].luma, B2 = pre[pre.length - 2].luma, dd = [];
      for (let i = 0; i < A.length; i += 53) dd.push(Math.abs(A[i] - B2[i]));
      dd.sort((x, y) => x - y);
      sigma = Math.max(1.5, dd[Math.floor(dd.length / 2)] * 1.4826);
    }
    // umbral sobre la diferencia suavizada 3×3 (el ruido baja ~3 veces, la estela no)
    const rad = opts.sens ? Math.max(2, Math.min(5, Math.round(b.r * 0.6))) : 1;
    const dThr = opts.sens ? Math.max(2.5, (3.6 * sigma) / (2 * rad + 1), contrastB * 0.025) : Math.max(6, (3.4 * sigma) / 3, contrastB * 0.05);
    this.lastNoise = sigma;
    // velocidad del palo justo antes del impacto (para no confundirlo con la bola)
    this.clubImpactT = 0;
    const clubSpeedPx = this.clubSpeed(pre, b, dir, sigma);
    const detections = [];
    let prev = null;
    const cands = [];
    const ballMassL = Math.PI * b.r * b.r * Math.max(20, b.contrast || 60);
    // lo que YA se movía antes del impacto (gente al fondo, banderas, ramas): la bola estaba
    // quieta hasta el impacto, así que eso no puede ser ella
    let premove = null, pmKey = '', slowSeen = false;
    const preMotion = (x0, x1, y0, y1, W, H) => {
      const key = `${x0},${x1},${y0},${y1}`;
      if (premove && key === pmKey) return premove;
      pmKey = key; premove = null;
      const A = pre[0], B = lastWithBall;
      if (!A || A === B || B.t - A.t < 0.02) return null;
      const thrM = Math.max(10, sigma * 4);
      const raw = new Uint8Array(W * H);
      const smp = [];
      for (let y = y0; y <= y1; y += 9) { const ro = y * w; for (let x = x0; x <= x1; x += 9) smp.push(B.luma[ro + x] - A.luma[ro + x]); }
      smp.sort((p, q) => p - q);
      const offP = smp.length ? smp[smp.length >> 1] : 0;
      let any = 0;
      for (let y = y0; y <= y1; y++) { const ro = y * w, rr = (y - y0) * W - x0; for (let x = x0; x <= x1; x++) if (Math.abs(B.luma[ro + x] - A.luma[ro + x] - offP) > thrM) { raw[rr + x] = 1; any++; } }
      if (!any) return (premove = new Uint8Array(W * H));
      // ensanchar 3 px: los bordes de algo que se mueve se desplazan entre fotogramas
      const out = new Uint8Array(W * H), R = 3;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!raw[y * W + x]) continue;
        for (let yy = Math.max(0, y - R); yy <= Math.min(H - 1, y + R); yy++) { const o = yy * W; for (let xx = Math.max(0, x - R); xx <= Math.min(W - 1, x + R); xx++) out[o + xx] = 1; }
      }
      return (premove = out);
    };
    for (let fi = 0; fi < frames.length; fi++) {
      const f = frames[fi];
      const x0 = dir > 0 ? Math.max(0, Math.floor(b.x + b.r * 1.6)) : 0;
      const x1 = dir > 0 ? w - 1 : Math.min(w - 1, Math.ceil(b.x - b.r * 1.6));
      const y0 = 0, y1 = Math.min(h - 1, Math.ceil(b.y + b.r * 3));
      const W = x1 - x0 + 1, H = y1 - y0 + 1;
      if (W < 4 || H < 4) continue;
      // diferencia positiva (algo blanco que no estaba) suavizada 3×3
      // exposición automática: entre dos fotogramas toda la imagen puede subir o bajar un poco
      // (el iPhone reajusta al moverse el jugador). Se resta ese cambio global (mediana).
      let off = 0;
      {
        const smp = [];
        for (let y = y0; y <= y1; y += 9) { const ro = y * w; for (let x = x0; x <= x1; x += 9) smp.push(f.luma[ro + x] - ref.luma[ro + x]); }
        if (smp.length > 40 && !this.cfg.noExpComp) { smp.sort((p, q) => p - q); off = smp[smp.length >> 1]; if (Math.abs(off) < 1) off = 0; }
      }
      const diff = new Int16Array(W * H);
      for (let y = y0; y <= y1; y++) {
        const ro = y * w, rr = (y - y0) * W - x0;
        for (let x = x0; x <= x1; x++) diff[rr + x] = f.luma[ro + x] - ref.luma[ro + x] - off;
      }
      const sm = rad === 1 ? box3(diff, W, H) : boxN(diff, W, H, rad);
      const mask = new Uint8Array(W * H);
      for (let y = y0; y <= y1; y++) {
        const dy = b.y - y;
        for (let x = x0; x <= x1; x++) {
          const k = (y - y0) * W + (x - x0);
          if (sm[k] <= dThr) continue;
          const dx = (x - b.x) * dir;
          const ang = Math.atan2(dy, dx);
          if (ang > -0.2 && ang < 1.25) mask[k] = 1;
        }
      }
      const comps = blobs(mask, W, H, x0, y0, f.luma, w, f.rgba ? f.rgba.data : null, sm, f.rgba && ref.rgba ? ref.rgba.data : null, this.cfg.noPreMotion ? null : preMotion(x0, x1, y0, y1, W, H));
      const list = [];
      for (const c of comps) {
        if (c.area < Math.PI * b.r * b.r * 0.22) continue;
        if (c.premove > 0.35) { if (Math.hypot(c.x - b.x, c.y - b.y) < b.r * 10) slowSeen = true; continue; } // ya se movía antes del golpe: no es la bola
        // lo que aparece es blanco (bola); una mano o un guante de color no. Solo si el cambio es intenso:
        // en una estela muy tenue el color es puro ruido
        if (c.chroma > 0.3 && c.mass / Math.max(1, c.area) > 22) continue;
        if (c.minor < D * 0.45 || c.minor > D * 2.6) continue; // ancho de la estela ≈ diámetro
        if (c.major > D * 26) continue;
        const dx = (c.x - b.x) * dir, dy = b.y - c.y;
        const dist = Math.hypot(dx, dy);
        if (dist < b.r * 2) continue;
        // la estela apunta hacia el origen (si es alargada)
        const elong = c.major / Math.max(c.minor, 1);
        if (elong > 1.7) {
          const angTo = Math.atan2(dy, dx), angS = Math.atan2(-Math.sin(c.angle), Math.cos(c.angle) * dir);
          let da = Math.abs(angTo - angS) % Math.PI; if (da > Math.PI / 2) da = Math.PI - da;
          if (da > 0.45) continue;
        }
        list.push({ ...c, dist, fi, t: f.t });
      }
      // estela partida en trozos (poca luz): unir los trozos alineados con el origen
      list.sort((a2, b2) => a2.dist - b2.dist);
      const merged = [];
      for (const c of list) {
        const ac = Math.atan2(b.y - c.y, (c.x - b.x) * dir);
        const m = merged.find((q) => {
          const aq = Math.atan2(b.y - q.y, (q.x - b.x) * dir);
          // solo trozos que juntos no pesan más que una bola (nunca pegar la bola al palo)
          return Math.abs(aq - ac) < 0.12 && Math.hypot(c.x - q.x, c.y - q.y) < (c.major + q.major) / 2 + D * 1.5 && ((q.mass || 0) + (c.mass || 0)) < ballMassL * 1.3;
        });
        if (!m) { merged.push({ ...c }); continue; }
        const wa = Math.max(1, m.mass || m.area), wb = Math.max(1, c.mass || c.area), ws = wa + wb;
        const gap = Math.hypot(c.x - m.x, c.y - m.y);
        m.major = Math.max(m.major, c.major, gap + (m.major + c.major) / 2);
        m.x = (m.x * wa + c.x * wb) / ws; m.y = (m.y * wa + c.y * wb) / ws;
        m.minor = Math.max(m.minor, c.minor); m.area += c.area; m.mass = (m.mass || 0) + (c.mass || 0);
        m.chroma = (m.chroma * wa + c.chroma * wb) / ws;
        m.dist = Math.hypot((m.x - b.x) * dir, b.y - m.y);
      }
      list.length = 0; list.push(...merged);
      cands.push(list);
      if (this.dbg) this.dbg.push({ fi, sens: !!opts.sens, list });
    }
    // elegir por fotograma: la más adelantada que siga una trayectoria coherente;
    // con dos posiciones ya hay velocidad: la siguiente debe caer donde se predice
    let prev2 = null;
    for (let fi = 0; fi < cands.length; fi++) {
      const list = cands[fi].slice().sort((a, b2) => b2.dist - a.dist);
      let pick = null;
      if (prev && prev2) {
        const k = (fi - prev.fi) / Math.max(1, prev.fi - prev2.fi);
        const px = prev.x + (prev.x - prev2.x) * k, py = prev.y + (prev.y - prev2.y) * k;
        const step = Math.hypot(prev.x - prev2.x, prev.y - prev2.y) * k;
        const tol = Math.max(b.r * 3, step * 0.28);
        let bestD = Infinity;
        for (const c of list) { const d = Math.hypot(c.x - px, c.y - py); if (d < tol && d < bestD) { bestD = d; pick = c; } }
        if (!pick) break; // la bola ha salido de la imagen
      } else {
        const tLoFrame = tSafe;
        for (const c of list) {
          if (prev) {
            // la bola estaba quieta en tLoFrame: desde entonces lleva al menos esta velocidad
            const vMinPrev = prev.dist / Math.max(1e-3, prev.t - tLoFrame);
            if (c.dist < prev.dist + vMinPrev * (c.t - prev.t) - b.r * 0.6) continue;
            // misma recta desde el origen (tolerancia según el ruido de posición)
            const tolA = Math.atan2(b.r * 1.5, prev.dist) + 0.045;
            const a1 = Math.atan2(b.y - prev.y, (prev.x - b.x) * dir), a2 = Math.atan2(b.y - c.y, (c.x - b.x) * dir);
            if (Math.abs(a1 - a2) > tolA) continue;
          }
          if (!prev && clubSpeedPx) {
            // velocidad implícita desde el impacto: la bola va más rápida que el palo
            const tMid = (pre[pre.length - 1].t + frames[0].t) / 2;
            const v = c.dist / Math.max(1e-3, c.t - tMid);
            if (v < clubSpeedPx * 1.08) continue;
          }
          if (prev) {
            if (c.dist <= prev.dist + b.r) continue;
            const a1 = Math.atan2(b.y - prev.y, (prev.x - b.x) * dir), a2 = Math.atan2(b.y - c.y, (c.x - b.x) * dir);
            if (Math.abs(a1 - a2) > 0.35) continue;
          }
          pick = c; break;
        }
      }
      if (pick) {
        // longitud de la estela (desenfoque): var = ℓ²/12 + D²/16 a lo largo del eje
        const varAx = (pick.major / 4) ** 2;
        const streak = Math.sqrt(Math.max(0, 12 * (varAx - (D * D) / 16)));
        // fondo que tiene detrás la bola en ese punto (en la imagen de antes del golpe)
        let bgS = 0, bgN = 0;
        for (let yy = Math.max(0, pick.miny | 0); yy <= Math.min(h - 1, pick.maxy | 0); yy += 2) for (let xx = Math.max(0, pick.minx | 0); xx <= Math.min(w - 1, pick.maxx | 0); xx += 2) { bgS += ref.luma[yy * w + xx]; bgN++; }
        detections.push({ x: pick.x, y: pick.y, t: pick.t, minor: pick.minor, major: pick.major, angle: pick.angle, fi, streak, mass: pick.mass, chroma: pick.chroma, bgF: bgN ? bgS / bgN : null });
        prev2 = prev; prev = pick;
      }
    }
    let mmPerPx = BALL_R_MM / b.r;
    // ¿Bola recolocada a mano? (aparece quieta en otro sitio)
    if (detections.length <= 1) {
      const last = frames[frames.length - 1];
      const still = this.findBall(last, detections[0] || { x: b.x, y: b.y }, { expR: b.r });
      if (still && (!detections[0] || Math.hypot(still.x - detections[0].x, still.y - detections[0].y) < b.r * 1.5 || Math.hypot(still.x - b.x, still.y - b.y) < b.r * 1.2)) {
        return { ok: false, relocated: true, reason: 'Bola recolocada', ball: b, refFrame: ref, frames: this.post };
      }
    }
    const tImpactLo = lastWithBall.t, tImpactHi = this.post[0].t;
    const fps = 1 / Math.max(1e-3, (this.post[this.post.length - 1].t - this.post[0].t) / (this.post.length - 1));
    // ¿hubo algo RÁPIDO (palo o bola)? Un golpe real siempre lo tiene; mover la bola con la mano, no
    const fastest = () => {
      let v = clubSpeedPx ? (clubSpeedPx * mmPerPx) / 1000 : 0;
      if (detections.length >= 2) {
        const a = detections[0], z = detections[detections.length - 1];
        if (z.t > a.t) v = Math.max(v, (Math.hypot(z.x - a.x, z.y - a.y) / (z.t - a.t)) * mmPerPx / 1000);
      } else if (detections.length === 1) {
        // un solo punto: estaba quieta en tSafe, así que como mínimo iba a esta velocidad
        const d0 = detections[0];
        if (d0.t > tSafe) v = Math.max(v, (Math.hypot(d0.x - b.x, d0.y - b.y) / (d0.t - tSafe)) * mmPerPx / 1000);
      }
      return v;
    };
    // ¿la bola se ESFUMÓ limpiamente? (su sitio queda vacío y alrededor todo igual que antes):
    // eso es un golpe aunque no se haya podido medir. Si alrededor hay una mano, un pie o el
    // palo apoyado, es que la han movido o tapado.
    const vanished = () => {
      const zf = frames[frames.length - 1];
      const ring = (f) => {
        let si = 0, ni = 0, so = 0, no = 0;
        const R2 = b.r * 2.4;
        for (let y = Math.max(0, Math.floor(b.y - R2)); y <= Math.min(h - 1, Math.ceil(b.y + R2)); y++) for (let x = Math.max(0, Math.floor(b.x - R2)); x <= Math.min(w - 1, Math.ceil(b.x + R2)); x++) {
          const d = Math.hypot(x - b.x, y - b.y), v = f.luma[y * w + x];
          if (d < b.r * 0.75) { si += v; ni++; } else if (d > b.r * 1.5 && d < R2) { so += v; no++; }
        }
        return { inn: si / Math.max(1, ni), out: so / Math.max(1, no) };
      };
      const a0 = ring(safe), z0 = ring(zf);
      const same = Math.abs(z0.out - a0.out) < Math.max(8, sigma * 2.5, (a0.inn - a0.out) * 0.12);
      const gone = z0.inn - z0.out < (a0.inn - a0.out) * 0.3;
      return same && gone;
    };
    const reject = (code, reason, voice) => { const fv = fastest(); return { ok: false, rejected: true, code, reason, voice, fast: fv > 10, fastSpeed: fv, loud: fv <= 10 && !detections.length && !slowSeen && vanished(), ball: b, fps, refFrame: ref, frames: this.post, pre: this.pre, detections }; };
    if (!detections.length) return reject('nofly', 'No vi salir la bola', 'No he visto salir la bola. Repite el golpe.');
    // ¿bola o cabeza del palo? Una estela conserva la "masa de luz" de la bola quieta (≈ π r² · contraste)
    // aunque sea larga; la cabeza del palo tiene 2–4 veces más. Si la mayoría pesa como un palo, es el palo.
    const ballMass = Math.PI * b.r * b.r * Math.max(20, b.contrast || 60);
    // bola quemada (blanca a pleno sol, saturada a 255): quieta parece menos brillante de lo
    // que es, y en vuelo (ya sin saturar) "pesa" más. Entonces el peso se exige menos y
    // deciden la velocidad y el orden (la bola va delante y más rápida que el palo)
    const sat = !this.cfg.noSat && (b.luma ?? b.peak ?? 0) >= 247 && (b.satFrac ?? 0) >= 0.5;
    const HV = sat ? 2.7 : 1.8, HV2 = sat ? 2.5 : 1.6;
    for (const d of detections) d.massRatio = d.mass ? d.mass / ballMass : 1;
    // la bola no se vuelve el doble de brillante de un fotograma al siguiente: un punto POSTERIOR
    // mucho más pesado que el anterior es otra cosa (alguien al fondo, una camiseta clara…)
    // que se cruzó justo donde iba la bola. Se corta ahí. (El palo pegado a la bola es lo
    // contrario: pesa el PRIMER punto, no los siguientes.)
    for (let k = 1; k < detections.length; k++) {
      const pm = detections[k - 1].massRatio, cm = detections[k].massRatio;
      if (cm > HV2 && cm > pm * 2) { detections.length = k; break; }
    }
    // bola quemada: el borde de una bola saturada parece más grande (los píxeles medio
    // cubiertos también llegan a 255) → radio inflado → velocidad baja. La estela en vuelo,
    // ya sin saturar, dice cuánto más brillante es de verdad (k); un borde gaussiano da el
    // desplazamiento: d = σ·(−Φ⁻¹(1/2k)). Solo si la saturación es clara.
    if (sat && !this.cfg.noSatFix) {
      // brillo real de la bola en vuelo = luz de la estela por área + el fondo que tapa;
      // en reposo = contraste + fondo de alrededor (saturado). k = cociente de los dos
      const cRest = Math.max(20, b.contrast || 60), bgRest = b.bg ?? b.out0 ?? 0;
      const ms = detections.slice(detections.length > 1 ? 1 : 0).filter((d) => d.massRatio > 0.6 && d.massRatio < 2.6 && d.bgF != null)
        .map((d) => (d.massRatio * cRest + d.bgF) / (cRest + bgRest)).sort((p2, q2) => p2 - q2);
      const kEst = ms.length ? ms[ms.length >> 1] : 0;
      if (kEst >= 1.25) {
        const dpx = Math.min(0.4, b.r * 0.06, 1.09 * -invPhi(0.5 / kEst));
        if (dpx > 0) { mmPerPx = BALL_R_MM / (b.r - dpx); this.satFix = { k: kEst, dpx }; }
      }
    }
    const heavy = detections.filter((d) => d.massRatio > HV).length;
    // estela demasiado tenue (se ve < 30 % de la luz de la bola): su posición no es fiable
    const weak = detections.filter((d) => d.massRatio < 0.3).length;
    if (weak * 2 >= detections.length) return reject('weak', 'La bola se veía demasiado tenue para medirla bien', 'La bola casi no se ve. Necesito más luz. Repite el golpe.');
    // ¿mucha luz para ser la bola? Puede ser la bola saliendo de la SOMBRA del jugador al sol
    // (brilla 2–3 veces más que quieta). La física decide: la bola sale al menos un 20 % más
    // rápida que la cabeza del palo; lo que va a la velocidad del palo es el palo.
    let outrunsClub = false;
    if (heavy * 2 > detections.length && clubSpeedPx > 0 && detections.length >= 2) {
      const a0 = detections[0], z0 = detections[detections.length - 1];
      const vTrack = Math.hypot(z0.x - a0.x, z0.y - a0.y) / Math.max(1e-3, z0.t - a0.t);
      outrunsClub = vTrack > clubSpeedPx * 1.2 && detections.every((d) => d.massRatio < 3.2);
    }
    // dos puntos, el último pesado y sin velocidad del palo para comparar: puede ser el palo
    // persiguiendo a una bola que ya salió de la imagen. No se puede saber: repetir
    if (detections.length === 2 && !clubSpeedPx && detections[1].massRatio > HV2) return reject('club', 'No se distingue la bola del palo', 'He visto el palo, pero no la bola. Repite el golpe.');
    if (heavy * 2 > detections.length && !outrunsClub) return reject('club', 'Vi el palo, no la bola (poca luz: la estela de la bola casi no se ve)', 'He visto el palo, pero no la bola. Necesito más luz. Repite el golpe.');
    // bola + palo pegados en un mismo punto (justo tras el impacto): la bola es la parte DELANTERA.
    // Se recoloca ese punto con su borde delantero y la longitud de estela de los puntos limpios.
    const light = detections.filter((d) => d.massRatio <= 1.6);
    if (light.length && light.length < detections.length) {
      const lm = light.reduce((a2, d) => a2 + d.major, 0) / light.length;
      for (const d of detections) {
        if (d.massRatio <= 1.6) continue;
        const ux = (d.x - b.x), uy = (d.y - b.y), ul = Math.hypot(ux, uy) || 1;
        const shift = Math.max(0, (d.major - lm) / 2);
        d.x += (ux / ul) * shift; d.y += (uy / ul) * shift; d.fixed = true;
      }
    }
    let vx, vy, conf, t0;
    const pts = detections.map((d) => ({ t: d.t, x: (d.x - b.x) * dir, y: b.y - d.y }));
    let single = detections.length < 2;
    if (!single) {
      // recta posición-tiempo (mínimos cuadrados)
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
      t0 = -fx.icpt / (fx.slope || 1);
      // dirección: la recta por el origen (la bola sale del punto de reposo) es muy estable
      let sxy = 0, sxx = 0;
      for (const p of pts) { sxy += p.x * p.y; sxx += p.x * p.x; }
      const angOrigin = Math.atan2(sxy / (sxx || 1), 1);
      const angFit = Math.atan2(vy, vx);
      const ang = angOrigin * 0.65 + angFit * 0.35;
      const sp = Math.hypot(vx, vy);
      vx = Math.cos(ang) * sp; vy = Math.sin(ang) * sp;
      // la bola nunca sale más lenta que la cabeza del palo que la golpea (smash > 1):
      // una "trayectoria" más lenta que el palo es el propio palo en el follow-through
      if (clubSpeedPx > 0 && sp < clubSpeedPx * 1.1) {
        if (detections.length === 2) { detections.length = 1; pts.length = 1; single = true; }
        else return reject('club', 'Lo que vi iba más lento que el palo: no era la bola', 'He visto el palo, pero no la bola. Repite el golpe.');
      }
      const plausible = t0 > tSafe - 0.004 && t0 < pts[0].t;
      conf = clamp(0.55 + 0.15 * detections.length - (plausible ? 0 : 0.3), 0.2, 0.97);
      // recta coherente: ningún punto lejos de la recta posición-tiempo
      if (pts.length >= 3) {
        let worst = 0;
        for (const q of pts) worst = Math.max(worst, Math.hypot(fx.icpt + fx.slope * q.t - q.x, fy.icpt + fy.slope * q.t - q.y));
        if (worst > Math.max(D * 1.3, 4)) return reject('incoherent', 'Trayectoria incoherente (no es una bola en vuelo)', 'La trayectoria no cuadra. Repite el golpe.');
      }
      if (!plausible && detections.length === 2) {
        // dos puntos incoherentes (probablemente el segundo es el palo): seguir con uno solo
        detections.length = 1; pts.length = 1; single = true;
      }
      // aprender el tiempo de exposición de la cámara (sirve cuando solo se ve la bola una vez)
      const st = detections.map((d) => d.streak).filter((x) => x > D * 0.6);
      if (st.length && plausible && detections.length >= 2) {
        const e = st.reduce((a, x) => a + x, 0) / st.length / sp;
        if (e > 1e-4 && e < 0.03) { LEARN.exposure = LEARN.exposure ? LEARN.exposure * 0.6 + e * 0.4 : e; LEARN.n++; }
      }
    }
    if (single) {
      // una sola posición
      const p = pts[0], d0 = detections[0];
      const dirAng = Math.atan2(p.y, p.x);
      // ángulo: mezcla de la dirección desde el origen y la orientación de la estela
      let ang = dirAng;
      if (d0.streak > D * 0.8) {
        let sa = Math.atan2(-Math.sin(d0.angle), Math.cos(d0.angle) * dir);
        if (Math.abs(sa - dirAng) > Math.PI / 2) sa += sa < dirAng ? Math.PI : -Math.PI;
        ang = dirAng * 0.6 + sa * 0.4;
      }
      let spd;
      const dist = Math.hypot(p.x, p.y);
      // la bola estaba quieta en tImpactLo: velocidad mínima posible
      const vMin = dist / Math.max(1e-3, p.t - tSafe);
      const cands2 = [];
      // 1) longitud de la estela con el tiempo de exposición aprendido
      if (LEARN.exposure && d0.streak > D * 0.6) cands2.push({ v: d0.streak / LEARN.exposure, c: 0.62, how: 'estela' });
      // 2) instante del impacto por la cabeza del palo
      if (this.clubImpactT && this.clubImpactT > tSafe - 0.004 && this.clubImpactT < p.t - 0.002) cands2.push({ v: dist / (p.t - this.clubImpactT), c: 0.55, how: 'palo' });
      // 3) velocidad del palo × smash típico
      if (clubSpeedPx) cands2.push({ v: clubSpeedPx * 1.3, c: 0.45, how: 'smash' });
      const valid = cands2.filter((k) => k.v >= vMin * 0.92 && k.v <= vMin * 4);
      const est = valid.find((k) => k.how === 'estela'), club = valid.find((k) => k.how === 'palo');
      if (LEARN.n >= 3 && est && club && Math.abs(est.v - club.v) / Math.max(est.v, club.v) < 0.12) {
        spd = (est.v + club.v) / 2;
        conf = 0.62;
      } else {
        return reject('single', 'Solo vi la bola en un fotograma', 'Solo vi la bola un instante. Repite el golpe. Con más luz irá mejor.');
      }
      spd = Math.max(spd, vMin);
      vx = Math.cos(ang) * spd; vy = Math.sin(ang) * spd;
    }
    const speedPx = Math.hypot(vx, vy);
    if (clubSpeedPx && speedPx < clubSpeedPx * 1.08) {
      return { ok: false, reason: 'Solo se vio el palo: la bola iba demasiado rápida o con poca luz', ball: b, fps, refFrame: ref, frames: this.post, clubSpeed: clubSpeedPx * mmPerPx / 1000 };
    }
    let ballSpeed = (speedPx * mmPerPx) / 1000;
    const vla = Math.atan2(vy, vx) * 57.2958;
    // físicamente imposible para un golpe de hierro/madera sin driver: no se acepta
    if (ballSpeed < 9 || ballSpeed > 80 || vla < -3 || vla > 58) return reject('range', `Lectura imposible (${ballSpeed.toFixed(0)} m/s, ${vla.toFixed(0)}°)`, 'Esa lectura es imposible. La descarto. Repite el golpe.');
    let hla = 0;
    if (this.cfg.estimateHLA && detections.length >= 2) {
      const fpx = (w / 2) / Math.tan((this.cfg.hfov * Math.PI) / 360);
      const Z0 = (fpx * BALL_R_MM) / b.r;
      const last = detections[detections.length - 1];
      const Z1 = (fpx * BALL_R_MM) / Math.max(last.minor / 2, 0.5);
      const X1 = ((last.x - b.x) * dir * Z1) / fpx;
      hla = clamp((Math.atan2(Z0 - Z1, X1) * 57.3) * 0.5, -12, 12);
      ballSpeed /= Math.cos(hla / 57.3);
    }
    // con pocos fotogramas por segundo la lectura es menos fiable
    if (fps < 40) conf = Math.max(0.15, conf - 0.25);
    if (conf < 0.5) return reject('lowconf', 'Lectura dudosa: descartada', 'Lectura dudosa. La descarto. Repite el golpe.');
    return { ok: true, pre: this.pre, ballSpeed, vla, hla, confidence: conf, detections, ball: b, mmPerPx, fps, t0, satFix: this.satFix, refFrame: ref, frames: this.post };
  }
}

// Apertura morfológica binaria: quita salientes más finos que ~2k px
function openMask(m, W, H, k) {
  // ventana deslizante separable: erosión = todos 1 en la ventana, dilatación = alguno 1
  const L = 2 * k + 1;
  const pass = (src, horiz, erode) => {
    const o = new Uint8Array(W * H);
    const n = horiz ? W : H, lines = horiz ? H : W, st = horiz ? 1 : W, ls = horiz ? W : 1;
    for (let l = 0; l < lines; l++) {
      const base = l * ls;
      let cnt = 0;
      for (let d = 0; d < k && d < n; d++) cnt += src[base + d * st];
      for (let i = 0; i < n; i++) {
        const add = i + k, rem = i - k - 1;
        if (add < n) cnt += src[base + add * st];
        if (rem >= 0) cnt -= src[base + rem * st];
        const win = Math.min(n - 1, i + k) - Math.max(0, i - k) + 1;
        o[base + i * st] = erode ? (cnt === L && win === L ? 1 : 0) : (cnt > 0 ? 1 : 0);
      }
    }
    return o;
  };
  const e = pass(pass(m, true, true), false, true);
  return pass(pass(e, true, false), false, false);
}

// Media 3×3 (suaviza ruido de sensor)
// Media (2r+1)×(2r+1) separable con suma deslizante
function boxN(src, W, H, r) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H), L = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const o = y * W; let acc = 0;
    for (let x = 0; x < Math.min(W, r); x++) acc += src[o + x];
    for (let x = 0; x < W; x++) {
      if (x + r < W) acc += src[o + x + r];
      if (x - r - 1 >= 0) acc -= src[o + x - r - 1];
      tmp[o + x] = acc / L;
    }
  }
  for (let x = 0; x < W; x++) {
    let acc = 0;
    for (let y = 0; y < Math.min(H, r); y++) acc += tmp[y * W + x];
    for (let y = 0; y < H; y++) {
      if (y + r < H) acc += tmp[(y + r) * W + x];
      if (y - r - 1 >= 0) acc -= tmp[(y - r - 1) * W + x];
      out[y * W + x] = acc / L;
    }
  }
  return out;
}

function box3(src, W, H) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { const o = y * W; for (let x = 1; x < W - 1; x++) tmp[o + x] = (src[o + x - 1] + src[o + x] + src[o + x + 1]) / 3; }
  for (let y = 1; y < H - 1; y++) { const o = y * W; for (let x = 0; x < W; x++) out[o + x] = (tmp[o + x - W] + tmp[o + x] + tmp[o + x + W]) / 3; }
  return out;
}

// Componentes conexas con momentos (orientación), brillo y croma (blancura)
// Inversa de la normal estándar (aproximación de Acklam, error < 1e-4 en lo que se usa)
function invPhi(p) {
  p = Math.min(0.999, Math.max(0.001, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let q, r;
  if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

function blobs(mask, W, H, ox, oy, luma, lw, rgb, dsum, rgbRef, premove) {
  const lab = new Int32Array(W * H);
  const out = [];
  const stack = new Int32Array(W * H);
  let label = 0;
  for (let i = 0; i < W * H; i++) {
    if (!mask[i] || lab[i]) continue;
    label++;
    let sp = 0; stack[sp++] = i; lab[i] = label;
    let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sl = 0, sc = 0, nc = 0, sd = 0, cN = 0, cD = 0, pm = 0;
    let minx = 1e9, maxx = -1, miny = 1e9, maxy = -1;
    while (sp) {
      const c = stack[--sp];
      const x = c % W, y = (c / W) | 0;
      n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      const gi = (y + oy) * lw + x + ox;
      sl += luma[gi];
      if (dsum) sd += dsum[c];
      if (premove && premove[c]) pm++;
      if (rgb && (n & 1)) {
        const j = gi * 4;
        if (rgbRef) {
          // color de lo que ha APARECIDO (diferencia con el fotograma de referencia): una bola blanca suma
          // lo mismo en R, G y B aunque esté muy desenfocada sobre hierba verde
          const a = rgb[j] - rgbRef[j], b = rgb[j + 1] - rgbRef[j + 1], c2 = rgb[j + 2] - rgbRef[j + 2];
          const mx = Math.max(a, b, c2), mn = Math.min(a, b, c2);
          if (mx > 2) { cN += mx - Math.max(mn, -mx); cD += 2 * mx; } // ponderado por intensidad: los píxeles tenues (ruidosos) cuentan menos
        } else { const mx = Math.max(rgb[j], rgb[j + 1], rgb[j + 2]), mn = Math.min(rgb[j], rgb[j + 1], rgb[j + 2]); sc += (mx - mn) / Math.max(mx, 1); nc++; }
      }
      if (n > 40000) break;
      if (x > 0 && mask[c - 1] && !lab[c - 1]) { lab[c - 1] = label; stack[sp++] = c - 1; }
      if (x < W - 1 && mask[c + 1] && !lab[c + 1]) { lab[c + 1] = label; stack[sp++] = c + 1; }
      if (y > 0 && mask[c - W] && !lab[c - W]) { lab[c - W] = label; stack[sp++] = c - W; }
      if (y < H - 1 && mask[c + W] && !lab[c + W]) { lab[c + W] = label; stack[sp++] = c + W; }
    }
    if (n < 3) continue;
    const mx = sx / n, my = sy / n;
    const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy;
    const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    out.push({
      x: mx + ox, y: my + oy, area: n, premove: pm / n, luma: sl / n, chroma: rgbRef ? (cD ? cN / cD : 0) : nc ? sc / nc : 0, mass: sd,
      minx: minx + ox, maxx: maxx + ox, miny: miny + oy, maxy: maxy + oy,
      major: Math.sqrt(Math.max(tr / 2 + disc, 0)) * 4, minor: Math.sqrt(Math.max(tr / 2 - disc, 0)) * 4,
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

  // Errores de cámara traducidos a algo que se pueda arreglar
  static explain(e) {
    const n = e && (e.name || '');
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Permiso de cámara denegado. Actívalo en Ajustes › Apps › Safari › Cámara › Permitir y vuelve a abrir CARRY.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No encuentro esa cámara. Pulsa “Elegir cámara” para buscarla otra vez.';
    if (n === 'BlackFrames') return 'La cámara solo da imagen negra en todos los modos. Cierra CARRY del todo (desliza hacia arriba), ábrela de nuevo y prueba otra vez; si sigue, reinicia el iPhone.';
    if (n === 'NotReadableError' || n === 'AbortError') return 'La cámara está ocupada por otra app (Cámara, FaceTime…). Ciérrala y vuelve a intentarlo.';
    if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador no da acceso a la cámara. Abre CARRY con Safari desde su dirección https.';
    return 'No se pudo abrir la cámara (' + (n || e?.message || 'error') + ').';
  }

  // Abre la cámara probando configuraciones de mejor a peor (60 fps es lo que importa)
  // Modos de cámara, de mejor a más compatible. Con "min" el iPhone mantiene los fps aunque
  // haya poca luz; si un modo da imagen negra o falla, se pasa al siguiente.
  rungs({ deviceId, facing }) {
    const sel = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing || 'environment' };
    const R = [
      { ...sel, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { min: 90, ideal: 120 }, _n: '720p 120 fps', _want: 80 },
      { ...sel, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { min: 50, ideal: 60 }, _n: '1080p 60 fps fijos', _want: 45 },
      { ...sel, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { min: 50, ideal: 60 }, _n: '720p 60 fps fijos', _want: 45 },
      { ...sel, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 }, _n: '1080p 60 fps', _want: 0 },
      { ...sel, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, _n: '720p 60 fps', _want: 0 },
      { ...sel, _n: 'básico', _want: 0 },
      { facingMode: facing || 'environment', _n: 'compatible (por orientación)', _want: 0 },
      { _n: 'cualquier cámara', _want: 0 },
    ];
    return R;
  }

  // Brillo medio de lo que muestra el vídeo ahora mismo (para detectar imagen negra)
  videoBrightness() {
    const v = this.video;
    if (!v.videoWidth) return -1;
    const c = (this._bc ||= document.createElement('canvas'));
    c.width = 32; c.height = 18;
    const g = (this._bg ||= c.getContext('2d', { willReadFrequently: true }));
    g.drawImage(v, 0, 0, 32, 18);
    const d = g.getImageData(0, 0, 32, 18).data;
    let s = 0, mx = 0;
    for (let i = 0; i < d.length; i += 4) { const l = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; s += l; if (l > mx) mx = l; }
    return Math.max(s / (d.length / 4), mx * 0.25);
  }
  // Espera a que llegue imagen de verdad (no negra). Devuelve true si la hay.
  async waitForImage(ms = 1800) {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      await new Promise((r) => setTimeout(r, 120));
      if (this.videoBrightness() > 3) return true;
    }
    return false;
  }

  // Abre el primer modo que de verdad dé imagen (y buenos fps)
  async openVerified({ deviceId, facing }, { from = 0 } = {}) {
    if (FAKE) { await this.attach(fakeStream(deviceId)); this.config = 'simulada'; return; }
    const R = this.rungs({ deviceId, facing });
    const key = (deviceId || facing || 'x');
    const saved = Settings_rung(key);
    const order = [];
    if (saved != null && saved >= from) order.push(saved);
    for (let i = from; i < R.length; i++) if (!order.includes(i)) order.push(i);
    let lastErr = null, best = null;
    for (const i of order) {
      const { _n, _want, ...v } = R[i];
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: v }); }
      catch (e) {
        lastErr = e;
        this.log('no admite ' + _n + ': ' + (e.name || '') + ' ' + (e.message || ''));
        if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw e;
        continue;
      }
      await this.attach(stream);
      const bright = await this.waitForImage();
      if (!bright) {
        this.log('imagen negra con ' + _n + ' → siguiente modo');
        this.releaseStream();
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      const fps = await this.measureFps(800);
      this.log(`${_n}: ${fps.toFixed(0)} fps con imagen`);
      if (fps >= _want || _want === 0) { this.config = _n; this.rungIdx = i; Settings_rung(key, i); return; }
      if (!best || fps > best.fps) best = { i, fps };
      this.releaseStream();
      await new Promise((r) => setTimeout(r, 250));
    }
    // ningún modo cumplió los fps deseados: usar el mejor que dio imagen
    if (best) {
      const { _n, _want, ...v } = R[best.i];
      void _want;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: v });
      await this.attach(stream);
      this.config = _n; this.rungIdx = best.i; Settings_rung(key, best.i);
      return;
    }
    throw lastErr || Object.assign(new Error('La cámara solo da imagen negra'), { name: 'BlackFrames' });
  }

  releaseStream() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    try { this.video.srcObject = null; } catch {}
  }

  log(msg) {
    const L = (LiveTracker.LOG ||= []);
    L.push(new Date().toLocaleTimeString() + ' ' + msg);
    while (L.length > 80) L.shift();
  }

  async start({ deviceId, facing = 'environment' } = {}) {
    this.stop();
    this.startOpts = { deviceId, facing };
    await this.openVerified({ deviceId, facing });
    return this.finishStart();
  }
  finishStart() {
    this.watch();
    LiveTracker.ACTIVE?.add(this);
    return this.settings;
  }

  // Engancha el flujo al vídeo. NO se tocan ajustes de la cámara ya abierta
  // (en iPhone eso puede dejar la imagen negra o congelada).
  async attach(stream) {
    const v = this.video;
    this.stream = stream;
    const track = stream.getVideoTracks()[0];
    this.track = track;
    try { this.caps = track.getCapabilities ? track.getCapabilities() : {}; } catch { this.caps = {}; }
    this.settings = track.getSettings ? track.getSettings() : {};
    this.camLabelRaw = track.label;
    v.muted = true; v.playsInline = true; v.autoplay = true;
    v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.setAttribute('autoplay', '');
    try { v.srcObject = null; } catch {}
    v.srcObject = stream;
    try { await v.play(); } catch (e) { this.log('play() ' + e.name); }
    for (let i = 0; i < 40 && !v.videoWidth; i++) await new Promise((r) => setTimeout(r, 50));
    this.running = true;
    this.fpsMeas = 0; this._last = 0; this._blackSince = 0;
    this._tsrc = null; this._tprobe = null; this._tcount = 0;
    if (this.detector.ring) this.detector.ring.length = 0;
    this.loop();
    track.onended = () => { this.log('la cámara se ha cortado'); this.recover(); };
    track.onmute = () => { this.log('la cámara se ha silenciado (iOS)'); };
    track.onunmute = () => { this.log('la cámara vuelve'); };
  }

  // Reloj de cada fotograma: el momento de captura si existe; si no, mediaTime solo si
  // avanza de forma coherente; si no, la hora de presentación. Se elige una vez y se mantiene.
  frameTime(now, meta) {
    const c = {
      capture: meta && meta.captureTime ? meta.captureTime / 1000 : null,
      media: meta && meta.mediaTime != null ? meta.mediaTime : null,
      expected: meta && meta.expectedDisplayTime ? meta.expectedDisplayTime / 1000 : null,
      now: now / 1000,
    };
    const P = (this._tprobe ||= []);
    P.push(c);
    if (P.length > 40) P.shift();
    // reevaluar el reloj cada ~30 fotogramas (el arranque es irregular)
    this._tcount = (this._tcount || 0) + 1;
    if (P.length >= 12 && (this._tcount % 30 === 0 || !this._tsrc)) {
      const Q = P.slice(-24);
      const wall = Q[Q.length - 1].now - Q[0].now;
      const ok = (k) => {
        const v = Q.map((x) => x[k]);
        if (v.some((x) => x == null)) return false;
        for (let i = 1; i < v.length; i++) { const d = v[i] - v[i - 1]; if (!(d > 0.002 && d < 0.25)) return false; }
        const ratio = (v[v.length - 1] - v[0]) / Math.max(1e-6, wall);
        return ratio > 0.85 && ratio < 1.18; // mismo ritmo que el reloj real
      };
      const best = ['capture', 'media', 'expected'].find(ok) || 'now';
      const rank = { capture: 0, media: 1, expected: 2, now: 3 };
      if (!this._tsrc || rank[best] < rank[this._tsrc]) {
        if (this._tsrc) this.log('reloj de fotogramas: cambio a ' + best);
        else this.log('reloj de fotogramas: ' + best);
        this._tsrc = best;
        // no mezclar fotogramas medidos con relojes distintos
        if (this.detector.ring && this.detector.state !== 'tracking') this.detector.ring.length = 0;
        this._last = 0;
      }
    }
    const v = c[this._tsrc || 'now'];
    return v != null ? v : c.now;
  }

  // fps reales medidos con los fotogramas que llegan
  measureFps(ms = 1000) {
    const v = this.video;
    return new Promise((res) => {
      if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return setTimeout(() => res(this.fpsMeas || 0), ms);
      const ts = [];
      const end = performance.now() + ms;
      const cb = (now) => { ts.push(now); if (now < end) v.requestVideoFrameCallback(cb); else res(ts.length > 3 ? (ts.length - 1) / ((ts[ts.length - 1] - ts[0]) / 1000) : 0); };
      v.requestVideoFrameCallback(cb);
      setTimeout(() => res(ts.length > 3 ? (ts.length - 1) / ((ts[ts.length - 1] - ts[0]) / 1000) : 0), ms + 600);
    });
  }

  // Vigilancia: pantalla siempre encendida y recuperación si iOS corta la cámara
  watch() {
    this.keepAwake();
    if (!this._vis) {
      this._vis = () => {
        if (document.visibilityState === 'visible' && this.running !== 'stopped') {
          this.keepAwake();
          const dead = !this.track || this.track.readyState === 'ended' || this.video.paused || !this.video.srcObject;
          if (dead) this.recover();
        }
      };
      document.addEventListener('visibilitychange', this._vis);
    }
    // vigilante de fotogramas: si dejan de llegar 2,5 s, reiniciar
    clearInterval(this._wd);
    this._wd = setInterval(() => {
      if (!this.running) return;
      if (document.visibilityState !== 'visible') return;
      if (this._lastFrameWall && performance.now() - this._lastFrameWall > 2500) { this.log('sin fotogramas 2,5 s'); this.recover(); }
    }, 1000);
  }
  async keepAwake() {
    try {
      if ('wakeLock' in navigator && (!this.wakeLock || this.wakeLock.released)) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.awake = true;
        this.wakeLock.addEventListener?.('release', () => { this.awake = false; });
      }
    } catch (e) { this.awake = false; this.log('wakeLock ' + (e.name || e.message)); }
  }
  async recover({ next = false } = {}) {
    if (this._recovering || this.running === 'stopped') return;
    this._recovering = true;
    try {
      this.log(next ? 'imagen negra: pruebo un modo más compatible…' : 'reiniciando cámara…');
      const o = this.startOpts || {};
      this.releaseStream();
      await new Promise((r) => setTimeout(r, 300));
      const from = next ? Math.min((this.rungIdx ?? 0) + 1, 7) : (this.rungIdx ?? 0);
      if (next) Settings_rung(o.deviceId || o.facing || 'x', null);
      await this.openVerified(o, { from });
      this.lastError = null;
      this.detector.state = this.detector.state === 'ready' ? 'searching' : this.detector.state;
      this.onRecover && this.onRecover();
    } catch (e) { this.lastError = LiveTracker.explain(e); this.log('no se pudo reiniciar: ' + (e.name || e.message)); }
    this._recovering = false;
    this._blackSince = 0;
  }

  stop() {
    this.running = false;
    this._gen = (this._gen || 0) + 1; // invalida bucles anteriores
    clearInterval(this._wd);
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
    if (this.video) this.video.srcObject = null;
  }
  dispose() {
    this.stop();
    this.running = 'stopped';
    LiveTracker.ACTIVE?.delete(this);
    if (this._vis) document.removeEventListener('visibilitychange', this._vis);
    try { this.wakeLock && this.wakeLock.release(); } catch {}
  }

  async setTorch(on) {
    try { await this.track.applyConstraints({ advanced: [{ torch: on }] }); return true; } catch { return false; }
  }
  async setZoom(z) {
    try { await this.track.applyConstraints({ advanced: [{ zoom: z }] }); return true; } catch { return false; }
  }

  loop() {
    const v = this.video;
    const gen = (this._gen = (this._gen || 0) + 1); // un único bucle vivo
    const useRVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const step = (now, meta) => {
      if (!this.running || gen !== this._gen) return;
      this._lastFrameWall = performance.now();
      const t = this.frameTime(now, meta);
      try { this.processFrame(t); } catch (e) { this.log('error procesando: ' + e.message); }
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
    // bola pequeña (trípode lejos): subir la resolución de análisis para medir mejor la escala
    const dc = this.detector.cand || this.detector.ball;
    if (this.detector.state === 'searching' && dc && this.detector.stableCount >= 6 && dc.r < 5.2 && dc.r > 1.5 && this.workW < Math.min(1440, vw) && !this._upscaled) {
      const k = Math.min(1440, vw) / this.workW;
      this.workW = Math.min(1440, vw);
      this._upscaled = true;
      const hnt = this.detector.searchHint || { x: dc.x, y: dc.y };
      this.detector.reset();
      this.detector.setSearchHint(hnt.x * k, hnt.y * k);
      if (this.detector.cfg.expR) this.detector.cfg.expR *= k;
      if (this.detector.cfg.zone) this.detector.cfg.zone = { x: this.detector.cfg.zone.x * k, y: this.detector.cfg.zone.y * k };
      this.detector.fixtures = null;
      this.log(`bola pequeña (${dc.r.toFixed(1)} px): análisis a ${this.workW} px`);
      return;
    }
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
      this.black = this.stats.meanLuma < 3;
      if (this.black && !FAKE) {
        this._blackSince ||= performance.now();
        if (performance.now() - this._blackSince > 2500 && !this._recovering) { this._blackSince = performance.now() + 4000; this.recover({ next: true }); }
      } else this._blackSince = 0;
    }
    // color: para comprobar que la bola es blanca y para la repetición
    frame.rgba = img;
    // FPS medido
    if (this._last) {
      const dt = t - this._last;
      if (dt > 0 && dt < 0.5) this.fpsMeas = this.fpsMeas ? this.fpsMeas * 0.93 + (1 / dt) * 0.07 : 1 / dt;
    }
    this._last = t;
    this.frameCount++;
    // imagen negra: no analizar (la bola "desaparecería" y se tomaría por un golpe)
    if (this.black && !FAKE) { this.onUpdate({ state: this.detector.state, black: true, fps: this.fpsMeas, w, h, scale }); return; }
    const res = this.detector.push(frame);
    res.fps = this.fpsMeas;
    res.w = w; res.h = h; res.scale = scale;
    if (this.arm) this.arm.update(frame);
    this.onUpdate(res);
    if (res.event === 'shot' || res.event === 'miss') {
      if (res.shot && res.shot.flipped) {
        this.detector.cfg.targetDir = res.shot.flipped;
        this.log('dirección de salida corregida: ' + res.shot.flipped);
        try { this.onFlip && this.onFlip(res.shot.flipped); } catch (e) { console.error(e); }
      }
      if (this.arm) this.arm.consume();
      if (this.onRecord && res.shot && !res.shot.relocated) { try { this.onRecord(this, res.shot); } catch (e) { console.error(e); } }
      this.onShot(res.shot, res);
    }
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

if (typeof window !== 'undefined') {
  window.__explain = (e) => LiveTracker.explain(e);
  // Safari solo concede "pantalla siempre encendida" tras un toque: pedirlo en cada toque
  LiveTracker.ACTIVE = new Set();
  const wake = () => { for (const t of LiveTracker.ACTIVE) if (t.running === true && !t.awake) t.keepAwake(); };
  document.addEventListener('pointerdown', wake, true);
  document.addEventListener('touchend', wake, true);
}

// Modo de cámara que funcionó en este iPhone (para arrancar rápido la próxima vez)
function Settings_rung(key, val) {
  try {
    const all = JSON.parse(localStorage.getItem('carry.v1.camrung') || '{}');
    if (val === undefined) return all[key] ?? null;
    if (val === null) delete all[key]; else all[key] = val;
    localStorage.setItem('carry.v1.camrung', JSON.stringify(all));
  } catch { return null; }
  return null;
}
