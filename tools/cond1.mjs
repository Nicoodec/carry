import { simulateShot } from './realbench.mjs';
const all = {
  sol: { light: 1.25, noise: 3, exposure: 1 / 1500, fps: 60, ballR: 8 },
  nublado: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8 },
  interior: { light: 0.6, noise: 8, exposure: 1 / 200, fps: 60, ballR: 7 },
  oscuro: { light: 0.42, noise: 10, exposure: 1 / 120, fps: 30, ballR: 7 },
  lejos: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 5 },
};
const name = process.argv[2] || 'nublado', c = { ...all[name], traps: !!process.env.TRAPS };
const shots = [[28, 30], [36, 24], [44, 20], [52, 16], [60, 13]];
for (let k = 0; k < shots.length; k++) {
  const [sp, v] = shots[k];
  const r = simulateShot(100 + k * 7 + name.length, c, sp, v, { zone: process.env.ZONE === '1' });
  const s = r.shot;
  console.log(name, sp, v, '→', s && s.ok ? `${s.ballSpeed.toFixed(1)} (${((s.ballSpeed / sp - 1) * 100).toFixed(1)}%) ${s.vla.toFixed(1)}° sens ${!!s.sensitive} det ${s.detections.length} masas ${s.detections.map((d) => d.massRatio?.toFixed(2)).join(' ')} r${s.ball.r.toFixed(2)}` : s?.reason);
}
