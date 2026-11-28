import { simulateShot } from './realbench.mjs';
const c = { light: 0.9, noise: 5, exposure: 1 / 500, fps: 60, ballR: 8 };
const [sp, v, sd] = process.argv.slice(2).map(Number);
const r = simulateShot(sd, c, sp, v);
const s = r.shot;
console.log(s.ok ? `${s.ballSpeed.toFixed(1)} ${s.vla.toFixed(1)}` : s.reason, 'ball', s.ball.x.toFixed(0), s.ball.y.toFixed(0), 'dets', s.detections?.map(d => `${d.fi}:${d.x.toFixed(0)},${d.y.toFixed(0)} M${d.major.toFixed(0)} m${d.minor.toFixed(0)}`).join(' / '), 'times', s.frames.map(f=>f.t.toFixed(3)).join(','));
