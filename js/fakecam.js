// ─────────────────────────────────────────────────────────────
//  CARRY · Cámara simulada (solo para pruebas en ordenador)
//  Se activa abriendo la app con ?fakecam. Dibuja una escena de
//  golpeo vista de frente: hierba, red, jugador y bola. Con
//  window.fakeShot(velocidad m/s, ángulo°) simula un golpe real.
// ─────────────────────────────────────────────────────────────
export const FAKE = typeof location !== 'undefined' && /[?&]fakecam/.test(location.search);

const DEVICES = [
  { deviceId: 'fake-ultra', kind: 'videoinput', label: 'Cámara trasera ultra gran angular (simulada)', fps: 60 },
  { deviceId: 'fake-wide', kind: 'videoinput', label: 'Cámara trasera (simulada)', fps: 60 },
  { deviceId: 'fake-front', kind: 'videoinput', label: 'Cámara delantera (simulada)', fps: 30 },
];

let shared = null;
class Scene {
  constructor() {
    this.c = document.createElement('canvas');
    this.c.width = 1280; this.c.height = 720;
    this.g = this.c.getContext('2d');
    this.ball = { x: 0.3, y: 0.76, r: 10 };
    this.shot = null;
    this.t0 = performance.now();
    this.light = 1.5;
    this.fps = 60;
    this.timer = setInterval(() => this.draw(), 1000 / 60);
  }
  draw() {
    const g = this.g, W = 1280, H = 720;
    const t = (performance.now() - this.t0) / 1000;
    if (this.fps < 60 && Math.floor(t * 60) % 2) return; // 30 fps
    const L = this.light;
    g.setTransform(1, 0, 0, 1, this.offset?.x || 0, this.offset?.y || 0);
    // fondo: red oscura arriba, hierba abajo
    g.fillStyle = `rgb(${30 * L},${38 * L},${34 * L})`; g.fillRect(0, 0, W, H * 0.62);
    g.strokeStyle = `rgba(80,90,85,${0.5 * L})`; g.lineWidth = 1;
    for (let x = 0; x < W; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H * 0.62); g.stroke(); }
    for (let y = 0; y < H * 0.62; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const gr = g.createLinearGradient(0, H * 0.62, 0, H);
    gr.addColorStop(0, `rgb(${50 * L},${95 * L},${45 * L})`); gr.addColorStop(1, `rgb(${40 * L},${80 * L},${36 * L})`);
    g.fillStyle = gr; g.fillRect(0, H * 0.62, W, H * 0.38);
    // objetos fijos del fondo (postes, cubo de bolas, carteles, árboles lejanos)
    if (!this.props) {
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      this.props = Array.from({ length: 46 }, () => ({ x: rnd() * W, y: rnd() * H * 0.9, w: 8 + rnd() * 50, h: 8 + rnd() * 70, c: 40 + rnd() * 140, round: rnd() < 0.4 }));
    }
    for (const p of this.props) {
      g.fillStyle = `rgb(${p.c * L * 0.9},${p.c * L},${p.c * L * 0.85})`;
      if (p.round) { g.beginPath(); g.arc(p.x, p.y, p.w / 2, 0, 7); g.fill(); } else g.fillRect(p.x, p.y, p.w, p.h);
    }
    // ruido de sensor
    g.fillStyle = 'rgba(255,255,255,0.03)';
    for (let i = 0; i < 300; i++) g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    // jugador (silueta) balanceándose
    const sw = this.shot ? Math.min(1, (performance.now() - this.shot.t) / 250) : 0.1 * Math.sin(t * 1.3);
    const bx = this.ball.x * W, by = this.ball.y * H;
    g.fillStyle = `rgb(${24 * L},${26 * L},${32 * L})`;
    g.beginPath(); g.ellipse(bx - 10, by - 270, 34, 40, 0, 0, 7); g.fill();
    g.fillRect(bx - 60, by - 230, 100, 178);
    g.fillRect(bx - 75, by - 55, 22, 42); g.fillRect(bx + 30, by - 55, 22, 42);
    // palo
    const ang = -1.2 + sw * 2.6;
    g.strokeStyle = `rgb(${70 * L},${70 * L},${75 * L})`; g.lineWidth = 5;
    g.beginPath(); g.moveTo(bx - 10, by - 150); g.lineTo(bx - 10 + Math.sin(ang) * 140, by - 150 + Math.cos(ang) * 140); g.stroke();
    // mano levantada (para armar): en el recuadro que use la app
    const now = performance.now();
    if (this.handUntil && now < this.handUntil && typeof window !== 'undefined' && window.__armZoneN) {
      const z = window.__armZoneN, cx = (z.x0 + z.x1) / 2 * W, cy = (z.y0 + z.y1) / 2 * H;
      const hw = (z.x1 - z.x0) * W * 0.28, hh = (z.y1 - z.y0) * H * 0.5;
      g.fillStyle = `rgb(${Math.min(255, 200 * L)},${Math.min(255, 160 * L)},${Math.min(255, 130 * L)})`;
      g.beginPath(); g.ellipse(cx, cy, hw, hh, 0, 0, 7); g.fill();
      g.fillRect(cx - hw * 0.35, cy, hw * 0.7, H); // brazo
    }
    // mano moviendo la bola despacio (no es un golpe)
    if (this.nudge) {
      const k = Math.min(1, (now - this.nudge.t) / 700);
      this.ball.x = this.nudge.x0 + (this.nudge.x1 - this.nudge.x0) * k;
      g.fillStyle = `rgb(${Math.min(255, 200 * L)},${Math.min(255, 160 * L)},${Math.min(255, 130 * L)})`;
      if (k < 1) { g.beginPath(); g.ellipse(this.ball.x * W, this.ball.y * H - 18, 40, 30, 0, 0, 7); g.fill(); }
      if (k >= 1 && now - this.nudge.t > 1100) this.nudge = null;
    }
    // bola
    let px = this.ball.x * W, py = this.ball.y * H;
    if (this.shot) {
      const dt = (performance.now() - this.shot.t) / 1000;
      const pxs = this.shot.pxs;
      px = bx + Math.cos(this.shot.a) * pxs * dt;
      py = by - Math.sin(this.shot.a) * pxs * dt;
      if (dt > 2.5) this.shot = null;
    }
    if (px < W + 30) {
      const blur = this.shot ? Math.min(30, this.shot.pxs / 1000) : 0;
      g.fillStyle = `rgb(${Math.min(255, 245 * L)},${Math.min(255, 245 * L)},${Math.min(255, 240 * L)})`;
      for (let k = 0; k <= Math.max(1, blur / 3); k++) {
        const f = blur ? k / Math.max(1, blur / 3) - 0.5 : 0;
        g.beginPath(); g.arc(px - Math.cos(this.shot?.a || 0) * blur * f, py + Math.sin(this.shot?.a || 0) * blur * f, this.ball.r, 0, 7); g.fill();
      }
    }
  }
  // velocidad m/s → px/s (escala real por el tamaño de la bola)
  hit(speed = 40, vla = 22) {
    const mmPerPx = 21.335 / this.ball.r;
    this.shot = { t: performance.now(), pxs: (speed * 1000) / mmPerPx, a: (vla * Math.PI) / 180 };
  }
}

export function fakeEnumerate() { return DEVICES.map((d) => ({ ...d })); }

export function fakeStream(deviceId) {
  if (!shared) shared = new Scene();
  const d = DEVICES.find((x) => x.deviceId === deviceId) || DEVICES[0];
  shared.fps = d.fps;
  const stream = shared.c.captureStream(60);
  const track = stream.getVideoTracks()[0];
  track.getSettings = () => ({ width: 1280, height: 720, frameRate: d.fps, deviceId: d.deviceId });
  track.getCapabilities = () => ({ frameRate: { max: d.fps }, width: { max: 1920 }, height: { max: 1080 } });
  Object.defineProperty(track, 'label', { value: d.label });
  return stream;
}

if (FAKE && typeof window !== 'undefined') {
  window.fakeShot = (speed, vla) => { if (!shared) shared = new Scene(); shared.hit(speed, vla); };
  window.fakeScene = () => shared;
  window.fakeHand = (sec = 1) => { if (!shared) shared = new Scene(); shared.handUntil = performance.now() + sec * 1000; };
  window.fakeNudge = (dx = 0.03) => { if (!shared) shared = new Scene(); shared.nudge = { t: performance.now(), x0: shared.ball.x, x1: shared.ball.x + dx }; };
}
