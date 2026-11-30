// ─────────────────────────────────────────────────────────────
//  CARRY · Componentes de interfaz reutilizables
// ─────────────────────────────────────────────────────────────
import { h, Units } from './util.js';
import { sfxUI } from './audio.js';

export function modal(content, opts = {}) {
  const sheet = h('div', { class: 'sheet' }, h('div', { class: 'grab' }), content);
  const m = h('div', { class: 'modal' }, sheet);
  const close = () => { m.remove(); opts.onClose && opts.onClose(); };
  m.addEventListener('click', (e) => { if (e.target === m && opts.dismiss !== false) close(); });
  document.body.appendChild(m);
  return close;
}

let toastEl = null, toastT = 0;
export function toast(text, ms = 2200, parent = document.body) {
  if (toastEl) toastEl.remove();
  toastEl = h('div', { class: 'toast glass' }, text);
  parent.appendChild(toastEl);
  clearTimeout(toastT);
  const el = toastEl;
  toastT = setTimeout(() => el.remove(), ms);
}

export function seg(options, value, onChange) {
  const el = h('div', { class: 'seg' });
  const render = (v) => {
    el.innerHTML = '';
    for (const [val, label] of options) {
      el.append(h('button', { class: val === v ? 'on' : '', onclick: () => { sfxUI(); render(val); onChange(val); } }, label));
    }
  };
  render(value);
  return el;
}
export function toggle(value, onChange) {
  const el = h('button', { class: 'switch' + (value ? ' on' : '') });
  el.onclick = () => { value = !value; el.classList.toggle('on', value); sfxUI(); onChange(value); };
  return el;
}
export function row(label, control, sub) {
  return h('div', { class: 'row' }, h('div', { class: 'lbl' }, label, sub ? h('small', {}, sub) : null), control);
}
export function select(options, value, onChange) {
  const el = h('select', { onchange: (e) => onChange(e.target.value) });
  for (const [v, l] of options) el.append(h('option', { value: v, selected: String(v) === String(value) }, l));
  return el;
}

// Bloque de "tiles" de datos de golpe
export const TILE_DEFS = {
  clubSpeed: { k: 'Vel. palo', f: (s) => Units.s(s.clubSpeed, 1), u: () => Units.sl(), est: (s) => s.estimated },
  ballSpeed: { k: 'Vel. bola', f: (s) => Units.s(s.ballSpeed, 1), u: () => Units.sl(), hl: true },
  smash: { k: 'Smash', f: (s) => (s.smash || 0).toFixed(2), u: () => '', est: (s) => s.estimated },
  vla: { k: 'Áng. salida', f: (s) => s.vla.toFixed(1), u: () => '°' },
  hla: { k: 'Dirección', f: (s) => dirFmt(s.hla), u: () => '°', est: (s) => s.estimated && !s.hlaMeasured },
  spin: { k: 'Spin', f: (s) => Math.round(s.spin), u: () => 'rpm', est: (s) => s.estimated },
  spinAxis: { k: 'Eje spin', f: (s) => dirFmt(s.spinAxis), u: () => '°', est: (s) => s.estimated },
  attack: { k: 'Ataque', f: (s) => (s.attack ?? 0).toFixed(1), u: () => '°', est: (s) => s.estimated },
  path: { k: 'Club path', f: (s) => dirFmt(s.path ?? 0), u: () => '°', est: (s) => s.estimated },
  face: { k: 'Cara', f: (s) => dirFmt(s.face ?? 0), u: () => '°', est: (s) => s.estimated },
  ftp: { k: 'Cara-path', f: (s) => dirFmt(s.faceToPath ?? 0), u: () => '°', est: (s) => s.estimated },
  dynLoft: { k: 'Loft din.', f: (s) => (s.dynLoft ?? 0).toFixed(1), u: () => '°', est: (s) => s.estimated },
  carry: { k: 'Carry', f: (s) => Units.d(s.carry, 1), u: () => Units.dl(), hl: true },
  total: { k: 'Total', f: (s) => Units.d(s.total, 1), u: () => Units.dl() },
  side: { k: 'Lateral', f: (s) => sideFmt(s.totalSide), u: () => Units.dl() },
  carrySide: { k: 'Lat. carry', f: (s) => sideFmt(s.carrySide), u: () => Units.dl() },
  curve: { k: 'Curva', f: (s) => sideFmt(s.curve), u: () => Units.dl() },
  height: { k: 'Altura', f: (s) => Units.d(s.height, 1), u: () => Units.dl() },
  landAngle: { k: 'Áng. caída', f: (s) => s.landAngle.toFixed(1), u: () => '°' },
  hangTime: { k: 'Tiempo vuelo', f: (s) => s.hangTime.toFixed(2), u: () => 's' },
  toPin: { k: 'A bandera', f: (s) => Units.d(s.toPin, 1), u: () => Units.dl(), hl: true },
};
export function dirFmt(v) {
  if (Math.abs(v) < 0.05) return '0.0';
  return (v < 0 ? 'I ' : 'D ') + Math.abs(v).toFixed(1);
}
export function sideFmt(m) {
  const v = Units.d(Math.abs(m), 1);
  if (Math.abs(m) < 0.05) return '0.0';
  return (m < 0 ? 'I ' : 'D ') + v;
}
export function tiles(keys, shot, cls = '') {
  const el = h('div', { class: 'tiles ' + cls });
  for (const k of keys) {
    const d = TILE_DEFS[k];
    if (!d) continue;
    let v = '—';
    try { v = shot ? d.f(shot) : '—'; } catch { v = '—'; }
    const est = shot && d.est && d.est(shot);
    el.append(h('div', { class: 'tile' + (d.hl ? ' hl' : '') + (est ? ' est' : '') }, h('div', { class: 'k' }, d.k), h('div', { class: 'v' }, v, h('small', {}, shot ? d.u() : ''))));
  }
  return el;
}

export const ICONS = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.6"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 20c4-12 10-14 18-12"/><path d="M3 20h18"/></svg>',
  card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 4v16M15 4v16"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  slope: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 17c3-1 5-6 9-6s6 4 9 3"/><path d="M6 7l2 2M12 5l1 3M18 7l-1 3"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>',
  wind: '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.2)"/><path d="M20 6 L27 22 L20 18 L13 22 Z" fill="#4aa3ff"/></svg>',
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V3l11 4-11 4"/></svg>',
};
ICONS.book = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/></svg>';
ICONS.play = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.8v14.4c0 .8.9 1.3 1.6.8l11-7.2c.6-.4.6-1.2 0-1.6l-11-7.2C7.9 3.5 7 4 7 4.8z"/></svg>';
ICONS.radar = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18c3-9 8-13 18-13"/><circle cx="17" cy="6.5" r="2.2"/><path d="M3 21h6"/><rect x="3.5" y="15" width="5" height="4" rx="1"/></svg>';
ICONS.stats = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V11M10 20V6M16 20v-6M22 20H2"/></svg>';
ICONS.tripod = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="6" rx="1.5"/><path d="M12 9v4M12 13l-6 8M12 13l6 8M12 13v8"/></svg>';
ICONS.download = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>';
ICONS.chev = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';
ICONS.trophy = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5a3 3 0 0 0 3.5 4M16 6h3.5a3 3 0 0 1-3.5 4M12 13v4M8 21h8M9 17h6"/></svg>';
ICONS.course = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 21V3l9 3.5L7 10"/><ellipse cx="12" cy="20" rx="9" ry="2.2"/></svg>';
ICONS.ball = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="9.5" cy="9.5" r=".6" fill="currentColor"/><circle cx="13" cy="8.5" r=".6" fill="currentColor"/><circle cx="15" cy="12" r=".6" fill="currentColor"/><circle cx="11" cy="13" r=".6" fill="currentColor"/></svg>';
ICONS.spark = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';
export function icon(name, cls) { const s = h('span', { class: 'ic' + (cls ? ' ' + cls : ''), html: ICONS[name] || '' }); return s; }

// Los números aparecen contando (como en las retransmisiones): anima cada valor numérico de un bloque
export function countUp(root, ms = 700) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const els = [...root.querySelectorAll('.v')];
  for (const el of els) {
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.textContent));
    if (!node) continue;
    const txt = node.textContent.trim();
    const m = txt.match(/^([+-]?)(\d+(?:[.,]\d+)?)(.*)$/);
    if (!m) continue;
    const target = parseFloat(m[2].replace(',', '.')), dec = (m[2].split(/[.,]/)[1] || '').length, sep = m[2].includes(',') ? ',' : '.';
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      node.textContent = m[1] + (target * e).toFixed(dec).replace('.', sep) + m[3];
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// Celebración: confeti y destellos (hoyo en uno, birdie, victoria)
export function celebrate(parent = document.body, intensity = 1) {
  const c = document.createElement('canvas');
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:40';
  parent.appendChild(c);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const W = (c.width = parent.clientWidth * dpr), H = (c.height = parent.clientHeight * dpr);
  const g = c.getContext('2d');
  const cols = ['#ff5a1f', '#ffb020', '#3ddc84', '#4aa3ff', '#ffffff', '#ff4d8d', '#ffe14d'];
  const n = Math.round(140 * intensity);
  const P = [];
  for (let i = 0; i < n; i++) {
    const fromLeft = i % 2 === 0;
    P.push({ x: fromLeft ? 0 : W, y: H * 0.75, vx: (fromLeft ? 1 : -1) * (6 + Math.random() * 14) * dpr, vy: -(10 + Math.random() * 16) * dpr, r: (3 + Math.random() * 5) * dpr, c: cols[i % cols.length], a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4 });
  }
  // destellos (fuegos artificiales) para el hoyo en uno
  const bursts = intensity >= 2 ? [0.3, 0.6, 0.9, 1.3, 1.7].map((t) => ({ t, x: W * (0.2 + Math.random() * 0.6), y: H * (0.15 + Math.random() * 0.3), c: cols[Math.floor(Math.random() * cols.length)] })) : [];
  let t0 = performance.now();
  const loop = (now) => {
    const t = (now - t0) / 1000;
    g.clearRect(0, 0, W, H);
    for (const p of P) {
      p.vy += 0.45 * dpr; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
      g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c; g.globalAlpha = Math.max(0, 1 - t / 3.5);
      g.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r); g.restore();
    }
    for (const b of bursts) {
      const bt = t - b.t; if (bt < 0 || bt > 1.4) continue;
      for (let k = 0; k < 36; k++) {
        const ang = (k / 36) * Math.PI * 2, rr = bt * 180 * dpr * (1 - bt * 0.3);
        g.globalAlpha = Math.max(0, 1 - bt / 1.4); g.fillStyle = b.c;
        g.beginPath(); g.arc(b.x + Math.cos(ang) * rr, b.y + Math.sin(ang) * rr + bt * bt * 40 * dpr, 2.6 * dpr, 0, 7); g.fill();
      }
    }
    g.globalAlpha = 1;
    if (t < 3.8) requestAnimationFrame(loop); else c.remove();
  };
  requestAnimationFrame(loop);
}
