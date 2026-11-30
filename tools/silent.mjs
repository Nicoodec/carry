import { simulateShot } from './realbench.mjs';
const C = { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8 };
const quiet = (s) => s && !s.ok && s.rejected && !s.fast && !s.loud;
let n = 0, loud = 0;
for (const [sp, ang] of [[0.3, 0], [0.8, 0.4], [1.5, 0], [2.5, 0.9], [1.0, -0.3], [0.5, 1.2]]) {
  const r = simulateShot(400 + n * 17, C, 40, 20, { nudge: sp, nudgeAng: ang }); n++;
  const s = r.shot; const q = !s || s.relocated || quiet(s);
  if (!q) loud++;
  console.log(`mano ${sp} m/s → ${s ? (s.ok ? 'LEÍDO!' : s.relocated ? 'recolocada' : s.code + ' rápido:' + s.fastSpeed.toFixed(1) + 'm/s') : 'nada'} → ${q ? 'silencio' : 'HABLA'}`);
}
console.log(`mover la bola: ${n - loud}/${n} en silencio`);
const C2 = { light: 1.25, noise: 3, exposure: 1 / 1500, fps: 60, ballR: 8 };
const r = simulateShot(100 + 4 * 7 + 3, C2, 60, 13);
console.log('golpe real mal leído →', r.shot?.code, 'rápido:', r.shot?.fastSpeed?.toFixed(1), '→', quiet(r.shot) ? 'silencio (MAL)' : 'habla (bien)');
