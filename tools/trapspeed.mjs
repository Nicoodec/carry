import { simulateShot } from './realbench.mjs';
const base = { light: 1.25, noise: 3, exposure: 1/1500, fps: 60, ballR: 8 };
for (const traps of [false, true]) {
  const out = [];
  for (let k = 0; k < 5; k++) {
    const sp = 30 + k * 8, v = 14 + k * 5;
    const r = simulateShot(100 + k * 7 + 3, { ...base, traps }, sp, v, { zone: true });
    out.push(r.shot && r.shot.ok ? `${sp}->${r.shot.ballSpeed.toFixed(1)}(${r.shot.detections.length}d)` : 'x');
  }
  console.log(traps ? 'TRAPS' : 'clean', out.join('  '));
}
