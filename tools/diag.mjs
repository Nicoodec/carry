import { simulateShot } from './realbench.mjs';
const c = { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8 };
for (const [sp, v, seed] of [[36, 24, 3], [52, 16, 5], [44, 20, 9]]) {
  const r = simulateShot(seed, c, sp, v);
  const s = r.shot;
  console.log('truth', sp, v, '| locked', r.locked, 'events', r.events.join(','), '| r est', s?.ball?.r?.toFixed(2), 'contrast', s?.ball?.contrast?.toFixed(0),
    '| read', s?.ok ? s.ballSpeed.toFixed(1) + ' ' + s.vla.toFixed(1) : s?.reason, '| dets', s?.detections?.map(d => `${d.x.toFixed(0)},${d.y.toFixed(0)} M${d.major.toFixed(0)} m${d.minor.toFixed(0)}`).join(' / '));
}
