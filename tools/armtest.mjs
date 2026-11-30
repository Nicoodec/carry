// Prueba del armado con la mano: escena realista, mano que entra en el recuadro
globalThis.localStorage ??= { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
const { makeScene, renderFrame } = await import('./realbench.mjs');
const { ShotDetector } = await import('../js/tracker.js');
const { ArmWatcher } = await import('../js/arm.js');
const W = 960, H = 540;
function run(name, cond, script) {
  const sc = makeScene(77, cond);
  const det = new ShotDetector({ targetDir: 'right' });
  const T = { detector: det, canvas: { width: W, height: H } };
  const A = new ArmWatcher(T);
  det.armedFn = () => A.armed;
  const ev = []; A.on((t) => ev.push(t));
  const fps = cond.fps, out = [];
  for (let i = 0; i < fps * 6; i++) {
    const t = i / fps;
    const st = { ball: { x: sc.ball.x, y: sc.ball.y }, club: null };
    const z = A.zoneN(W, H);
    script(t, st, sc, z);
    const f = renderFrame(sc, st, t);
    if (st.handRect) {
      // pintar una mano (piel) dentro del recuadro, sobre los fotogramas ya renderizados
      const { x0, y0, x1, y1 } = st.handRect;
      for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) {
        const j = y * W + x; f.luma[j] = 150; const k = j * 4; f.rgba.data[k] = 205; f.rgba.data[k + 1] = 160; f.rgba.data[k + 2] = 130;
      }
    }
    const r = det.push(f);
    A.update(f);
    if (r.event && r.event !== 'locked') out.push(`${t.toFixed(2)}s ${r.event}`);
  }
  console.log(name.padEnd(28), 'eventos armado:', ev.join(',') || '-', '| detector:', out.join(', ') || '-', '| zona', JSON.stringify(A.zoneN(W, H) && Object.fromEntries(Object.entries(A.zoneN(W, H)).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v]))));
  return { ev, A };
}
const cond = { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 6 };
const hand = (t0, t1) => (t, st, sc, z) => { if (z && t > t0 && t < t1) { const cx = (z.x0 + z.x1) / 2 * W, cy = (z.y0 + z.y1) / 2 * H, hw = (z.x1 - z.x0) * W * 0.18, hh = (z.y1 - z.y0) * H * 0.35; st.handRect = { x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh }; } };
if (!process.env.ONLY) run('sin mano', cond, () => {});
if (!process.env.ONLY) run('mano 2.5–3.3 s', cond, hand(2.5, 3.3));
if (!process.env.ONLY) run('mano demasiado corta 0.1 s', cond, hand(2.5, 2.6));
if (!process.env.ONLY) run('mano antes de bola fija', cond, hand(0.05, 0.25));
// mover la bola sin armar: NO debe leer nada
if (!process.env.ONLY) run('mover bola sin armar', cond, (t, st, sc) => { if (t > 3) { const s = Math.min((t - 3) * 120, 60); st.ball = { x: sc.ball.x + s, y: sc.ball.y }; st.hand = { x: sc.ball.x + s, y: sc.ball.y - 14 }; } });
// armar y golpear
run('armar y golpear', cond, (t, st, sc, z) => {
  hand(2.5, 3.0)(t, st, sc, z);
  const tImp = 4.0, pxs = 45 * 1000 / (21.335 / 6);
  if (t >= tImp) { const s = (t - tImp) * pxs; st.ball = { x: sc.ball.x + Math.cos(0.35) * s, y: sc.ball.y - Math.sin(0.35) * s, bx: Math.cos(0.35) * pxs / 500, by: -Math.sin(0.35) * pxs / 500 }; if (st.ball.x > W + 40) st.ball = null; }
});
// golpe y, medio segundo después, el palo (final del swing) pasa por el recuadro: no debe decir nada
run('golpe + palo por el recuadro', cond, (t, st, sc, z) => {
  hand(2.5, 3.0)(t, st, sc, z);
  const tImp = 4.0, pxs = 45 * 1000 / (21.335 / 6);
  if (t >= tImp) { const s = (t - tImp) * pxs; st.ball = { x: sc.ball.x + Math.cos(0.35) * s, y: sc.ball.y - Math.sin(0.35) * s, bx: Math.cos(0.35) * pxs / 500, by: -Math.sin(0.35) * pxs / 500 }; if (st.ball.x > W + 40) st.ball = null; }
  hand(4.4, 4.9)(t, st, sc, z);
});
