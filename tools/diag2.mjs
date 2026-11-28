import { simulateShot } from './realbench.mjs';
import { LEARN } from '../js/tracker.js';
const CONDS = {
  sol: { light: 1.25, noise: 3, exposure: 1 / 1500, fps: 60, ballR: 8 },
  interior: { light: 0.6, noise: 8, exposure: 1 / 200, fps: 60, ballR: 7 },
  oscuro: { light: 0.42, noise: 10, exposure: 1 / 120, fps: 30, ballR: 7 },
};
const shots = [[28, 30], [36, 24], [44, 20], [52, 16], [60, 13]];
const only = process.argv[2];
for (const [name, c] of Object.entries(CONDS)) {
  if (only && only !== name) continue;
  LEARN.exposure = 0;
  for (let k = 0; k < shots.length; k++) {
    const [sp, v] = shots[k];
    const r = simulateShot(100 + k * 7 + name.length, c, sp, v);
    const s = r.shot;
    console.log(name, sp, v, '=>', s.ok ? `${s.ballSpeed.toFixed(1)} ${s.vla.toFixed(1)} conf ${s.confidence.toFixed(2)} r ${s.ball.r.toFixed(2)}` : s.reason, '| dets', s.detections?.map(d => `${d.fi}:${d.x.toFixed(0)},${d.y.toFixed(0)} st${d.streak.toFixed(0)}`).join(' '), '| exp', LEARN.exposure ? (1 / LEARN.exposure).toFixed(0) : '-');
  }
}
