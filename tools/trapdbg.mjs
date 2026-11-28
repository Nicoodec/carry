import { makeScene, renderFrame } from './realbench.mjs';
import { ShotDetector } from '../js/tracker.js';
const conds = { sol: { light: 1.25, noise: 3, exposure: 1/1500, fps: 60, ballR: 8, traps: true }, lejos: { light: 0.9, noise: 5, exposure: 1/500, fps: 60, ballR: 5, traps: true } };
for (const [n, c] of Object.entries(conds)) for (const zone of [false, true]) {
  const sc = makeScene(107 + n.length, c);
  const f = renderFrame(sc, { ball: { x: sc.ball.x, y: sc.ball.y }, club: null }, 0);
  const det = new ShotDetector({ targetDir: 'right' });
  const R = c.ballR, b = sc.ball;
  if (zone) { det.cfg.hitZone = { x0: b.x - R*5, x1: b.x + R*5, y0: b.y - R*4, y1: b.y + R*3 }; det.cfg.expR = R; }
  const orig = det.roundness.bind(det); const log = [];
  det.roundness = (ff, x, y, r, bg, pk) => { const o = orig(ff, x, y, r, bg, pk); log.push({ x: x|0, y: y|0, r: +r.toFixed(1), ...o, cv: +o.cv.toFixed(2) }); return o; };
  const t = Date.now();
  const best = det.findBall(f, null, { all: true });
  console.log(n, zone ? 'ZONA' : 'libre', 'bola', b.x|0, b.y|0, '→', best ? `${best.x|0},${best.y|0} r${best.r.toFixed(1)}` : 'null', (Date.now()-t)+'ms');
  for (const l of log.filter(l => Math.hypot(l.x-b.x,l.y-b.y) < 15*R)) console.log('   ', JSON.stringify(l));
}
