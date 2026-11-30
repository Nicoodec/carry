import { simulateShot } from './realbench.mjs';
const CONDS = {
  interior: { light: 0.6, noise: 8, exposure: 1 / 200, fps: 60, ballR: 7 },
  oscuro: { light: 0.42, noise: 10, exposure: 1 / 120, fps: 30, ballR: 7 },
};
const shots = [[28, 30], [36, 24], [44, 20], [52, 16], [60, 13]];
for (const [name, c] of Object.entries(CONDS)) for (let k = 0; k < shots.length; k++) {
  const [sp, v] = shots[k];
  const r = simulateShot(100 + k * 7 + name.length, c, sp, v);
  const s = r.shot;
  console.log(name, sp, v, '→', s ? (s.ok ? `${s.ballSpeed.toFixed(1)} ${s.vla.toFixed(1)}° conf ${s.confidence.toFixed(2)} det ${s.detections.length} ` + s.detections.map((d) => `[${d.x.toFixed(0)},${d.y.toFixed(0)} t${(d.t*1000).toFixed(0)} m${(d.mass / (Math.PI * s.ball.r ** 2 * s.ball.contrast)).toFixed(2)}]`).join(' ') + ` ball ${s.ball.x.toFixed(0)},${s.ball.y.toFixed(0)} r${s.ball.r.toFixed(1)} t0 ${(s.t0*1000).toFixed(0)}` : s.reason) : 'none');
}
for (const [name, c] of Object.entries({ sol: { light: 1.25, noise: 3, exposure: 1 / 1500, fps: 60, ballR: 8 }, nublado: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8 }, lejos: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 5 } })) for (let k = 0; k < shots.length; k++) {
  const [sp, v] = shots[k];
  const r = simulateShot(100 + k * 7 + name.length, c, sp, v);
  const s = r.shot;
  console.log(name, sp, v, '→', s && s.ok ? `${s.ballSpeed.toFixed(1)} ${s.vla.toFixed(1)}° det ${s.detections.length} masas ` + s.detections.map((d) => (d.mass / (Math.PI * s.ball.r ** 2 * s.ball.contrast)).toFixed(2)).join(' ') : s?.reason);
}
