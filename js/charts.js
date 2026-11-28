// ─────────────────────────────────────────────────────────────
//  CARRY · Gráficas: trayectoria lateral, vista cenital y dispersión
// ─────────────────────────────────────────────────────────────
import { Units, M_TO_YD } from './util.js';

// Extrae una trayectoria compacta relativa a la línea de objetivo
export function compactTrajectory(result, aim = 0) {
  const fx = Math.sin(aim), fz = Math.cos(aim), rx = Math.cos(aim), rz = -Math.sin(aim);
  const s = result.start;
  const pts = [];
  const step = Math.max(1, Math.floor(result.path.length / 70));
  for (let i = 0; i < result.path.length; i += step) {
    const p = result.path[i];
    const dx = p.x - s[0], dz = p.z - s[2];
    pts.push([+(dx * fx + dz * fz).toFixed(2), +(p.y - s[1]).toFixed(2), +(dx * rx + dz * rz).toFixed(2), +p.t.toFixed(3)]);
  }
  const l = result.path[result.path.length - 1];
  pts.push([+((l.x - s[0]) * fx + (l.z - s[2]) * fz).toFixed(2), +(l.y - s[1]).toFixed(2), +((l.x - s[0]) * rx + (l.z - s[2]) * rz).toFixed(2), +l.t.toFixed(3)]);
  return { pts, hang: result.hangTime };
}

const COLORS = ['#ff5a1f', '#ffb020', '#3ddc84', '#4aa3ff', '#c77dff', '#ff4d8d', '#2ee6d6', '#ffe14d'];
export function clubColor(id) {
  const order = ['DR', '3W', '5W', 'HY', '4I', '5I', '6I', '7I', '8I', '9I', 'PW', 'GW', 'SW', 'LW', 'PT'];
  return COLORS[Math.max(0, order.indexOf(id)) % COLORS.length];
}

function setup(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = canvas.clientWidth || 300, h = canvas.clientHeight || 200;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}
function niceStep(range, target = 6) {
  const raw = range / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

// Vista lateral (altura vs distancia)
export function drawSide(canvas, shots, opts = {}) {
  const { g, w, h } = setup(canvas);
  const yd = Units.dist === 'yd';
  const k = yd ? M_TO_YD : 1;
  let maxX = 50, maxY = 10;
  for (const s of shots) for (const p of s.traj.pts) { maxX = Math.max(maxX, p[0] * k); maxY = Math.max(maxY, p[1] * k); }
  maxX *= 1.08; maxY *= 1.25;
  const L = 34, B = 22, T = 10, R = 10;
  const sx = (w - L - R) / maxX, sy = (h - T - B) / Math.max(maxY, maxX * 0.18);
  // rejilla
  g.strokeStyle = 'rgba(255,255,255,0.07)'; g.fillStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1;
  g.font = '600 10px ui-rounded, -apple-system, sans-serif';
  const st = niceStep(maxX);
  for (let x = 0; x <= maxX; x += st) {
    const X = L + x * sx; g.beginPath(); g.moveTo(X, T); g.lineTo(X, h - B); g.stroke();
    g.textAlign = 'center'; g.fillText(Math.round(x), X, h - 7);
  }
  const sty = niceStep(maxY, 4);
  for (let y = 0; y <= maxY; y += sty) {
    const Y = h - B - y * sy; if (Y < T) break;
    g.beginPath(); g.moveTo(L, Y); g.lineTo(w - R, Y); g.stroke();
    g.textAlign = 'right'; g.fillText(Math.round(y), L - 5, Y + 3);
  }
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.moveTo(L, h - B); g.lineTo(w - R, h - B); g.stroke();
  // trayectorias
  shots.forEach((s, i) => {
    const last = i === shots.length - 1;
    g.strokeStyle = opts.colorBy === 'club' ? clubColor(s.club) : last ? '#ff5a1f' : 'rgba(255,255,255,0.28)';
    g.lineWidth = last ? 2.6 : 1.4;
    g.globalAlpha = last ? 1 : 0.8;
    g.beginPath();
    s.traj.pts.forEach((p, j) => { const X = L + p[0] * k * sx, Y = h - B - Math.max(0, p[1]) * k * sy; j ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.stroke();
    if (last) {
      const l = s.traj.pts[s.traj.pts.length - 1];
      g.fillStyle = '#fff'; g.beginPath(); g.arc(L + l[0] * k * sx, h - B, 3.5, 0, 7); g.fill();
    }
  });
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.textAlign = 'left';
  g.fillText(Units.dl(), 4, h - 7);
}

// Vista cenital con dispersión
export function drawTop(canvas, shots, opts = {}) {
  const { g, w, h } = setup(canvas);
  const k = Units.dist === 'yd' ? M_TO_YD : 1;
  let maxF = 50, maxS = 10;
  for (const s of shots) for (const p of s.traj.pts) { maxF = Math.max(maxF, p[0] * k); maxS = Math.max(maxS, Math.abs(p[2] * k)); }
  maxF *= 1.08; maxS = Math.max(maxS * 1.3, maxF * 0.12);
  const B = 14, T = 14;
  const sf = (h - T - B) / maxF;
  const ss = Math.min((w / 2 - 10) / maxS, sf);
  const cx = w / 2;
  g.strokeStyle = 'rgba(255,255,255,0.07)'; g.fillStyle = 'rgba(255,255,255,0.45)'; g.font = '600 10px ui-rounded, -apple-system, sans-serif';
  const st = niceStep(maxF);
  for (let f = 0; f <= maxF; f += st) {
    const Y = h - B - f * sf; g.beginPath(); g.moveTo(0, Y); g.lineTo(w, Y); g.stroke();
    g.textAlign = 'left'; g.fillText(Math.round(f), 4, Y - 3);
  }
  g.strokeStyle = 'rgba(255,255,255,0.3)'; g.setLineDash([4, 5]);
  g.beginPath(); g.moveTo(cx, h - B); g.lineTo(cx, T); g.stroke(); g.setLineDash([]);
  shots.forEach((s, i) => {
    const last = i === shots.length - 1;
    const col = opts.colorBy === 'club' ? clubColor(s.club) : last ? '#ff5a1f' : 'rgba(255,255,255,0.3)';
    g.strokeStyle = col; g.lineWidth = last ? 2.4 : 1.2;
    g.beginPath();
    let carryPt = null;
    s.traj.pts.forEach((p, j) => {
      const X = cx + p[2] * k * ss, Y = h - B - p[0] * k * sf;
      j ? g.lineTo(X, Y) : g.moveTo(X, Y);
      if (!carryPt && p[3] >= s.traj.hang - 1e-3 && j > 2) carryPt = [X, Y];
    });
    g.stroke();
    const l = s.traj.pts[s.traj.pts.length - 1];
    g.fillStyle = col;
    g.beginPath(); g.arc(cx + l[2] * k * ss, h - B - l[0] * k * sf, last ? 4 : 2.6, 0, 7); g.fill();
    if (carryPt) { g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); g.arc(carryPt[0], carryPt[1], last ? 4.5 : 3, 0, 7); g.stroke(); }
  });
  // elipse de dispersión (carry) si hay suficientes
  const pts = shots.filter((s) => s.carry).map((s) => [s.carrySide * k, s.carry * k]);
  if (pts.length >= 4) {
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    let cxx = 0, cyy = 0, cxy = 0;
    for (const p of pts) { cxx += (p[0] - mx) ** 2; cyy += (p[1] - my) ** 2; cxy += (p[0] - mx) * (p[1] - my); }
    cxx /= pts.length - 1; cyy /= pts.length - 1; cxy /= pts.length - 1;
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy;
    const l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    g.save();
    g.translate(cx + mx * ss, h - B - my * sf);
    g.scale(1, -1);
    g.rotate(ang);
    g.strokeStyle = 'rgba(255,176,32,0.8)'; g.fillStyle = 'rgba(255,176,32,0.08)'; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(0, 0, Math.sqrt(l1) * 1.6 * ss, Math.sqrt(l2) * 1.6 * sf, 0, 0, 7); g.fill(); g.stroke();
    g.restore();
  }
}
