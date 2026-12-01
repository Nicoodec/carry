// Ajuste de los coeficientes aerodinámicos a las medias publicadas de Trackman (PGA y LPGA):
// carry, altura máxima y ángulo de caída a la vez.  node tools/aerofit.mjs [FIT=1]
const { simulateShot, flatWorld, airDensity, AERO } = await import('../js/physics.js');
const env = { tempC: 20, altitude: 0, humidity: 55, rho: airDensity(20, 0, 55), windSpeed: 0, windDir: 0 };
const mph = 0.44704, yd = 0.9144;
// [nombre, bola mph, salida °, spin rpm, carry yd, altura yd, caída °]
export const TM = [
  ['PGA DR', 167, 10.9, 2686, 275, 32, 38], ['PGA 3W', 158, 9.2, 3655, 243, 30, 43], ['PGA 5W', 152, 9.4, 4350, 230, 31, 47], ['PGA HY', 146, 10.2, 4437, 225, 29, 47],
  ['PGA 3I', 142, 10.4, 4630, 212, 27, 46], ['PGA 4I', 137, 11.0, 4836, 203, 28, 48], ['PGA 5I', 132, 12.1, 5361, 194, 31, 49], ['PGA 6I', 127, 14.1, 6231, 183, 30, 50],
  ['PGA 7I', 120, 16.3, 7097, 172, 32, 50], ['PGA 8I', 115, 18.1, 7998, 160, 31, 50], ['PGA 9I', 109, 20.4, 8647, 148, 30, 51], ['PGA PW', 102, 24.2, 9304, 136, 29, 52],
  ['LPGA DR', 140, 13.2, 2611, 218, 25, 37], ['LPGA 3W', 132, 11.2, 2704, 195, 23, 39], ['LPGA 5W', 128, 12.1, 4501, 185, 25, 43], ['LPGA 7W', 123, 12.7, 4693, 174, 26, 46],
  ['LPGA 4I', 116, 14.3, 4801, 169, 24, 43], ['LPGA 5I', 112, 14.8, 5081, 161, 23, 45], ['LPGA 6I', 109, 17.1, 5943, 152, 25, 46], ['LPGA 7I', 104, 19.0, 6699, 141, 26, 47],
  ['LPGA 8I', 100, 20.8, 7494, 130, 25, 47], ['LPGA 9I', 93, 23.9, 7589, 119, 26, 47], ['LPGA PW', 86, 24.4, 8403, 107, 24, 48],
];
const sim = ([, bs, la, sp]) => simulateShot({ club: '7I', ballSpeed: bs * mph, vla: la, hla: 0, spin: sp, spinAxis: 0 }, env, flatWorld('fairway'), [0, 0, 0], 0, {});
const evalAll = () => TM.map((r) => { const s = sim(r); return { c: (s.carry / yd - r[4]) / r[4] * 100, hh: (s.height / yd - r[5]) / r[5] * 100, la: s.landAngle - r[6], s }; });
const rms = (a) => Math.sqrt(a.reduce((x, v) => x + v * v, 0) / a.length);
const score = () => { const E = evalAll(); return rms(E.map((e) => e.c)) * 1 + rms(E.map((e) => e.hh)) * 0.35 + rms(E.map((e) => e.la)) * 0.25; };
const show = () => {
  const E = evalAll();
  console.log(TM.map((r, i) => `${r[0].padEnd(8)} carry ${(E[i].s.carry / yd).toFixed(0).padStart(3)}/${r[4]} ${E[i].c >= 0 ? '+' : ''}${E[i].c.toFixed(1)}%  altura ${(E[i].s.height / yd).toFixed(0)}/${r[5]}  caída ${E[i].s.landAngle.toFixed(0)}/${r[6]}°`).join('\n'));
  console.log(`RMS carry ${rms(E.map((e) => e.c)).toFixed(2)}%  altura ${rms(E.map((e) => e.hh)).toFixed(1)}%  caída ${rms(E.map((e) => e.la)).toFixed(1)}°`);
};
show();
if (process.env.FIT) {
  const keys = ['cdHigh', 'cdS', 'clA', 'clP', 'clMax', 'spinTau'];
  const lim = { spinTau: [18, 40], clMax: [0.3, 0.6], cdHigh: [0.18, 0.26] };
  let best = score();
  const step = { cdHigh: 0.01, cdS: 0.02, clA: 0.03, clP: 0.04, clMax: 0.03, spinTau: 4 };
  for (let it = 0; it < 40; it++) {
    let improved = false;
    for (const k of keys) for (const sgn of [1, -1]) {
      const old = AERO[k]; const nv = old + sgn * step[k];
      if (lim[k] && (nv < lim[k][0] || nv > lim[k][1])) continue;
      AERO[k] = nv;
      const s = score();
      if (s < best - 1e-4) { best = s; improved = true; } else AERO[k] = old;
    }
    if (!improved) { for (const k of keys) step[k] /= 2; if (step.cdS < 1e-3) break; }
  }
  console.log('\nAJUSTADO:', JSON.stringify(Object.fromEntries(keys.map((k) => [k, +AERO[k].toFixed(4)]))));
  show();
}
