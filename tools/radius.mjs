import { makeScene, renderFrame } from './realbench.mjs';
import { ShotDetector } from '../js/tracker.js';
const C = {
  sol: { light: 1.25, noise: 3, ballR: 8 }, nublado: { light: 0.9, noise: 5, ballR: 8 }, interior: { light: 0.6, noise: 8, ballR: 7 },
  oscuro: { light: 0.42, noise: 10, ballR: 7 }, lejos: { light: 0.9, noise: 5, ballR: 5 },
};
for (const fit of [false, true]) for (const traps of [false, true]) {
  const row = [];
  for (const [n, c] of Object.entries(C)) {
    const errs = [];
    for (let k = 0; k < 6; k++) {
      const sc = makeScene(200 + k * 11, { ...c, traps });
      const det = new ShotDetector({ targetDir: 'right' }); det.cfg.noEdgeFit = !fit;
      // como en directo: varios fotogramas y promedio
      let rs = [];
      for (let i = 0; i < 8; i++) { const f = renderFrame(sc, { ball: { x: sc.ball.x, y: sc.ball.y } }, i / 60); const b = det.findBall(f, { x: sc.ball.x, y: sc.ball.y }, { expR: c.ballR }); if (b) rs.push(b.r); }
      if (rs.length) errs.push((rs.reduce((a, x) => a + x, 0) / rs.length / c.ballR - 1) * 100);
    }
    const m = errs.reduce((a, x) => a + x, 0) / Math.max(1, errs.length), mx = Math.max(...errs.map(Math.abs));
    row.push(`${n} ${m >= 0 ? '+' : ''}${m.toFixed(1)}% (máx ${mx.toFixed(1)})`);
  }
  console.log(fit ? 'AJUSTE BORDE' : 'antes       ', traps ? 'trampas' : 'limpio ', ' | ', row.join(' | '));
}
