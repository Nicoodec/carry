// Golpes rápidos con la bola adelantada en la imagen: solo 1 detección
import { simulateShot } from './realbench.mjs';
import { LEARN } from '../js/tracker.js';
const c = { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8 };
LEARN.exposure = 0;
// primero algunos golpes lentos (varias detecciones) para aprender la exposición
for (const [sp, v, sd] of [[30, 28, 1], [34, 26, 2]]) { const r = simulateShot(sd, c, sp, v); console.log('aprendizaje', sp, r.shot?.ok ? r.shot.ballSpeed.toFixed(1) : r.shot?.reason, 'exp', LEARN.exposure ? '1/' + Math.round(1 / LEARN.exposure) : '-'); }
let errs = [];
for (const [sp, v, sd] of [[58, 14, 11], [62, 12, 12], [55, 16, 13], [64, 11, 14], [60, 13, 15]]) {
  const r = simulateShot(sd, { ...c }, sp, v);
  const s = r.shot;
  if (s?.ok) errs.push(Math.abs(s.ballSpeed - sp) / sp * 100);
  console.log(sp, v, '=>', s?.ok ? `${s.ballSpeed.toFixed(1)} ${s.vla.toFixed(1)} dets ${s.detections.length} conf ${s.confidence.toFixed(2)}` : s?.reason);
}
console.log('error medio', (errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(1) + '%');
