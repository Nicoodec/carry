// Sesión realista de muchos golpes seguidos (node tools/session.mjs)
// Lo que el banco simple no tenía y pasa de verdad en la red:
//  · la bola se coloca y el jugador apoya el palo justo detrás (pegado o a 1–2 cm)
//  · waggle, sombra del jugador encima de la bola, golpe a los 0,6–4 s de colocarla
//  · subida del palo, bajada rápida, impacto y la siguiente bola enseguida
// Cuenta: golpes leídos, descartados con aviso y PERDIDOS EN SILENCIO.
globalThis.localStorage ??= { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
const { makeScene, renderFrame } = await import('./realbench.mjs');
const { ShotDetector } = await import('../js/tracker.js');
const { ArmWatcher } = await import('../js/arm.js');

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const W = 960, H = 540;

export function session(cond, seed, nShots = 10, opts = {}) {
  const rnd = mulberry(seed);
  const sc = makeScene(seed, cond);
  sc.fastNoise = true;
  const b = sc.ball;
  const det = new ShotDetector({ targetDir: (opts.mirror ? 'left' : 'right') === (opts.wrongDir ? 'left' : 'right') ? 'right' : 'left', noExpComp: !!process.env.NOCOMP, noSat: !!process.env.NOSAT, noSatFix: !!process.env.NOSATFIX });
  if (opts.zone !== false) { const R = cond.ballR; const bx = opts.mirror ? W - 1 - b.x : b.x; det.cfg.hitZone = { x0: bx - R * 6, x1: bx + R * 6, y0: b.y - R * 4, y1: b.y + R * 3 }; det.cfg.expR = R; }
  const T = { detector: det, canvas: { width: W, height: H } };
  const A = new ArmWatcher(T);
  det.armedFn = () => A.armed;
  const fps = cond.fps, dt = 1 / fps;
  const mmPerPx = 21.335 / cond.ballR;
  // guion de golpes
  const plan = [];
  let t = 0.3;
  for (let k = 0; k < nShots; k++) {
    const place = t;
    const address = 0.6 + rnd() * 3.4; // tiempo de la bola quieta (con el palo detrás) hasta empezar la subida
    const gap = rnd() < 0.35 ? 0 : rnd() * 1.6; // palo pegado o a 0–1,6 r
    const shadow = rnd() < (opts.shadow ?? 0.3) ? 0.35 + rnd() * 0.3 : 0; // sombra del jugador sobre la bola
    const speed = 30 + rnd() * 30, vla = 12 + rnd() * 18;
    const tTake = place + address, tImp = tTake + 0.9 + rnd() * 0.3;
    plan.push({ place, gap, shadow, speed, vla, tTake, tImp, waggle: rnd() < 0.5 });
    t = tImp + 1.6 + rnd() * 2.2; // recoger otra bola
  }
  const out = plan.map(() => ({ res: 'perdido' }));
  const tEnd = t + 1;
  for (let i = 0; i < Math.round(tEnd * fps); i++) {
    const tt = i * dt;
    const k = plan.findIndex((p, j) => tt >= p.place && (j === plan.length - 1 || tt < plan[j + 1].place));
    const st = { ball: null, club: null };
    if (k >= 0) {
      const p = plan[k];
      const pxs = (p.speed * 1000) / mmPerPx, a = (p.vla * Math.PI) / 180;
      const addrX = b.x - b.r - p.gap * b.r - 14 * b.r / 8;
      if (tt < p.tImp) {
        // bola rodando los primeros 0,3 s (empujada con el palo) y luego quieta
        const roll = Math.max(0, 1 - (tt - p.place) / 0.3);
        st.ball = { x: b.x - roll * b.r * 5, y: b.y };
        if (tt < p.tTake) {
          const wg = p.waggle ? Math.sin((tt - p.place) * 5) * b.r * 0.8 : 0;
          st.club = { x: addrX - roll * b.r * 5 + wg, y: b.y + 2, blur: 0 };
        } else if (tt < p.tImp - 0.06) {
          // subida: el palo se va hacia atrás y sale de la zona
          const s = (tt - p.tTake) / 0.5;
          if (s < 1) st.club = { x: addrX - s * b.r * 30, y: b.y + 2 - s * b.r * 8, blur: 4 };
        } else {
          st.club = { x: b.x - (p.tImp - tt) * pxs * 0.7 - 10, y: b.y + 4, blur: pxs * 0.7 * cond.exposure };
        }
        if (p.shadow && tt > p.place + 0.4 && tt < p.tImp + 0.3) st.shadow = p.shadow;
      } else {
        const s = (tt - p.tImp) * pxs, blur = pxs * cond.exposure;
        st.ball = { x: b.x + Math.cos(a) * s, y: b.y - Math.sin(a) * s, bx: Math.cos(a) * blur, by: -Math.sin(a) * blur };
        if (st.ball.x > W + 40 || st.ball.y < -40) st.ball = null;
        if (tt - p.tImp < 0.08) st.club = { x: b.x + (tt - p.tImp) * pxs * 0.7, y: b.y + 2 - (tt - p.tImp) * pxs * 0.2, blur: pxs * 0.7 * cond.exposure };
        if (p.shadow && tt < p.tImp + 0.3) st.shadow = p.shadow;
      }
    }
    const f = renderFrame(sc, st, tt);
    if (st.shadow) {
      // sombra del cuerpo: oscurece una franja ancha que tapa la bola
      const x0 = Math.max(0, Math.round(b.x - b.r * 12)), x1 = Math.min(W, Math.round(b.x + b.r * 3));
      const y0 = Math.max(0, Math.round(b.y - b.r * 10)), y1 = Math.min(H, Math.round(b.y + b.r * 6));
      const m = 1 - st.shadow;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const j = y * W + x, q = j * 4;
        f.luma[j] = Math.round(f.luma[j] * m);
        f.rgba.data[q] *= m; f.rgba.data[q + 1] *= m; f.rgba.data[q + 2] *= m;
      }
    }
    if (opts.walker) {
      // campo de prácticas: gente caminando al fondo, por donde cruza la bola (camiseta clara)
      for (let wk = 0; wk < 2; wk++) {
        const wx = ((tt * (60 + wk * 35) + wk * 400) % (W + 200)) - 100, wy = sc.horizon - 150 + wk * 40;
        for (let y = Math.max(0, wy | 0); y < Math.min(H, wy + 120); y++) for (let x = Math.max(0, wx | 0); x < Math.min(W, wx + 26); x++) {
          const j = y * W + x, q = j * 4, top = y < wy + 50;
          const R = top ? 200 : 40, G = top ? 190 : 45, B = top ? 175 : 60;
          f.luma[j] = (R * 77 + G * 150 + B * 29) >> 8; f.rgba.data[q] = R; f.rgba.data[q + 1] = G; f.rgba.data[q + 2] = B;
        }
      }
    }
    if (opts.mirror) {
      // trípode al otro lado: la bola sale hacia la izquierda de la imagen
      const L = f.luma, D = f.rgba.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W >> 1; x++) {
        const a = y * W + x, z = y * W + W - 1 - x;
        const t = L[a]; L[a] = L[z]; L[z] = t;
        for (let c = 0; c < 4; c++) { const u = D[a * 4 + c]; D[a * 4 + c] = D[z * 4 + c]; D[z * 4 + c] = u; }
      }
    }
    if (opts.ae) {
      // exposición automática del iPhone: durante el swing la imagen sube o baja un 6–10 %
      const p = k >= 0 ? plan[k] : null;
      const g = p && tt > p.tTake && tt < p.tImp + 0.4 ? 1 + opts.ae * Math.sin((tt - p.tTake) * 7) : 1;
      if (g !== 1) for (let j = 0; j < f.luma.length; j++) { f.luma[j] = Math.min(255, f.luma[j] * g); const q = j * 4; f.rgba.data[q] *= g; f.rgba.data[q + 1] *= g; f.rgba.data[q + 2] *= g; }
    }
    const r = det.push(f);
    A.update(f);
    if (opts.trace && tt > opts.trace[0] && tt < opts.trace[1]) {
      const key = r.state + (r.event ? ':' + r.event : '');
      if (key !== session._k) console.log(`      ${tt.toFixed(2)} ${key} ${r.presence != null ? 'pres ' + r.presence.toFixed(2) : ''} ${det.cand ? 'cand ' + det.cand.x.toFixed(1) + ',' + det.cand.y.toFixed(1) + ' r' + det.cand.r.toFixed(1) : ''} ${det.ball ? 'ball ' + det.ball.x.toFixed(1) + ',' + det.ball.y.toFixed(1) : ''} ${r.shot ? (r.shot.code || r.shot.reason) + ' det' + (r.shot.detections?.length ?? '') : ''} armed=${A.armed}`);
      session._k = key;
    }
    if (r.shot && r.shot.flipped) { det.cfg.targetDir = r.shot.flipped; (out.flips ||= []).push(tt.toFixed(2)); }
    if (r.event === 'shot' || r.event === 'miss' || r.event === 'moved') {
      A.consume?.();
      // ¿a qué golpe corresponde?
      const j = plan.findIndex((p) => Math.abs(tt - p.tImp) < 0.25);
      const s = r.shot;
      const kind = r.event === 'moved' ? 'movida' : s?.ok ? 'leído' : s?.relocated ? 'recolocada' : s?.rejected && !s.fast && !s.loud ? 'silencio' : 'aviso';
      if (j >= 0 && out[j].res === 'perdido') {
        out[j] = { res: kind, code: s?.code, err: s?.ok ? Math.abs(s.ballSpeed - plan[j].speed) / plan[j].speed * 100 : null, t: tt };
      } else if (kind === 'leído' || kind === 'aviso') (out.fantasmas ||= []).push(`${tt.toFixed(2)}s ${kind}${s?.code ? ' ' + s.code : ''}`);
      if (opts.verbose) console.log(`   ${tt.toFixed(2)}s ${r.event} ${kind} ${s?.code || ''} ${j >= 0 ? '(golpe ' + j + ')' : ''}`);
    }
  }
  return { plan, out };
}

if (process.argv[1] && process.argv[1].endsWith('session.mjs')) {
  const CONDS = {
    sol: { light: 1.25, noise: 3, exposure: 1 / 1500, fps: 60, ballR: 8 },
    nublado: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8 },
    interior: { light: 0.6, noise: 8, exposure: 1 / 200, fps: 60, ballR: 7 },
    lejos: { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 5 },
    '30fps': { light: 0.9, noise: 5, exposure: 1 / 500, fps: 30, ballR: 7 },
  };
  if (process.env.EXTRA) {
    for (const k of Object.keys(CONDS)) delete CONDS[k];
    Object.assign(CONDS, {
      cerca: { light: 1.0, noise: 4, exposure: 1 / 800, fps: 60, ballR: 13 },
      muylejos: { light: 1.0, noise: 4, exposure: 1 / 800, fps: 60, ballR: 4 },
      '120fps': { light: 1.1, noise: 5, exposure: 1 / 1000, fps: 120, ballR: 7 },
      '120lejos': { light: 1.1, noise: 5, exposure: 1 / 1000, fps: 120, ballR: 5 },
      quemada: { light: 1.25, noise: 3, exposure: 1 / 500, fps: 60, ballR: 8, ballGain: 1.9 },
      quemada120: { light: 1.25, noise: 3, exposure: 1 / 1000, fps: 120, ballR: 7, ballGain: 1.9 },
    });
  }
  const only = process.env.ONLY;
  const tot = {};
  for (const [name, c] of Object.entries(CONDS)) {
    if (only && only !== name) continue;
    const cnt = {}; const errs = []; let fant = [];
    for (let s = 0; s < (+process.env.SEEDS || 3); s++) {
      const { out, plan } = session(c, 1000 + s * 31 + name.length, 8, { wrongDir: !!process.env.WRONGDIR, mirror: !!process.env.MIRROR, walker: !!process.env.WALK, ae: +process.env.AE || 0, verbose: !!process.env.V, trace: process.env.TR ? process.env.TR.split(',').map(Number) : null });
      out.forEach((o, i) => { cnt[o.res] = (cnt[o.res] || 0) + 1; if (o.err != null) errs.push(o.err); if (process.env.V3 && o.err != null && o.err > 2) console.log('   ERR', i, o.err.toFixed(1) + '%', JSON.stringify({ sp: +plan[i].speed.toFixed(1), vla: +plan[i].vla.toFixed(1) })); if (process.env.V2 && o.res !== 'leído') console.log('   golpe', i, o.res, o.code || '', JSON.stringify({ gap: +plan[i].gap.toFixed(2), sh: +plan[i].shadow.toFixed(2), addr: +(plan[i].tTake - plan[i].place).toFixed(2) })); });
      fant = fant.concat(out.fantasmas || []); if (out.flips) console.log('   CAMBIOS DE DIRECCIÓN', out.flips.join(', '));
      for (const k in cnt) tot[k] = tot[k];
    }
    const n = Object.values(cnt).reduce((a, x) => a + x, 0);
    const avg = errs.length ? (errs.reduce((a, x) => a + x, 0) / errs.length).toFixed(1) : '-';
    console.log(`${name.padEnd(9)} leídos ${cnt['leído'] || 0}/${n}  error vel ${avg}%  ${JSON.stringify(cnt)}${fant.length ? '  FANTASMAS ' + fant.join(', ') : ''}`);
  }
}
