// ─────────────────────────────────────────────────────────────
//  CARRY · Aplicación: navegación, inicio, selección de campo,
//  ajustes y estadísticas
// ─────────────────────────────────────────────────────────────
import { h, $, Units, mean, std, fmtDate, rng, makeNoise } from './util.js';
import { Settings, Shots, Rounds, Records } from './state.js';
import { COURSES, THEMES, TEES, TIMES, ARCH, courseLayout } from './course.js';
import { LaunchMonitor, exportCSV, startRigTracker } from './lm.js';
import { Preflight, chooseCameraWizard } from './preflight.js';
import { Rig, KIND_LABEL } from './rig.js';
import { renderGuide } from './guide.js';
import { renderDiag } from './diag.js';
import { HomeHero, holeOfTheDay } from './hero.js';
import { courseThumb } from './thumbs.js';
import { PlayMode, PCOLORS } from './play.js';
import { Recorder } from './recorder.js';
import { modal, toast, seg, toggle, row, select, icon } from './ui.js';
import { unlockAudio, setVoice, setSoundEnabled, sfxUI, setVoiceEngine, say, loadVoz, voiceInfo } from './audio.js';
import { drawSide, drawTop, clubColor } from './charts.js';
import { CLUB_IDS, clubById } from './clubs.js';

const screens = {};
let current = null, currentCtl = null;

function getScreen(id) {
  if (!screens[id]) { const el = h('div', { class: 'screen', id }); document.body.append(el); screens[id] = el; }
  return screens[id];
}

export function nav(id, params) {
  sfxUI();
  if (currentCtl && currentCtl.unmount && current !== id) { try { currentCtl.unmount(); } catch {} }
  currentCtl = null;
  for (const s of Object.values(screens)) s.classList.remove('active');
  const el = getScreen(id);
  el.classList.add('active');
  current = id;
  window.__carry = { nav, get ctl() { return currentCtl; } };
  if (id === 'home') currentCtl = renderHome(el);
  else if (id === 'courses') currentCtl = renderCourses(el, params);
  else if (id === 'settings') renderSettings(el);
  else if (id === 'stats') renderStats(el);
  else if (id === 'setup') { currentCtl = renderSetup(el); }
  else if (id === 'diag') { currentCtl = renderDiag(el, nav); }
  else if (id === 'guide') { renderGuide(el, nav, params?.back || 'home'); Settings.set('seenGuide', true); }
  else if (id === 'lm') { currentCtl = new LaunchMonitor(el, nav); currentCtl.mount(); }
  else if (id === 'play') { currentCtl = new PlayMode(el, nav, params); currentCtl.mount(); }
  // modo horizontal recomendado en simulador
  if ((id === 'play' || id === 'lm') && window.screen.orientation?.lock) window.screen.orientation.lock('landscape').catch(() => {});
}

// Pantalla de montaje: elegir cámara + preparación guiada
function renderSetup(el) {
  el.innerHTML = '';
  // vídeo a pantalla completa detrás del aviso (iOS no procesa vídeos invisibles)
  const video = h('video', { playsinline: true, muted: true, autoplay: true, style: 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover' });
  el.append(video, h('div', { class: 'loader' }, h('div', { class: 'ball' }), h('div', { class: 't' }, 'Preparando la cámara…')));
  unlockAudio();
  let tracker = null, pf = null, closed = false;
  const ctl = { unmount() { closed = true; if (pf) pf.close(); if (tracker) tracker.dispose(); el.innerHTML = ''; } };
  const begin = async (forceChoose) => {
    if (forceChoose) {
      const chosen = await new Promise((res) => chooseCameraWizard(res));
      if (!chosen) { if (!closed) nav('home'); return; }
    }
    if (closed) return;
    try { tracker = await startRigTracker(video, {}); }
    catch (e) { toast((e && e.name ? '' : '') + (window.__explain ? window.__explain(e) : 'No se pudo abrir la cámara: revisa el permiso en Ajustes › Apps › Safari › Cámara'), 6000); nav('home'); return; }
    if (closed) { tracker.dispose(); return; }
    pf = new Preflight({
      tracker, video, title: 'Preparar cámara y trípode',
      onDone: (ok) => { pf = null; if (tracker) tracker.dispose(); tracker = null; if (ok) toast('Montaje guardado: la próxima vez la bola se busca en ese sitio', 3000); if (!closed) nav('home'); },
      onChangeCamera: () => { pf.close(); },
    });
    // "Elegir cámara" desde la preparación: volver a elegir
    pf.onChangeCamera = () => { const p0 = pf; pf = null; p0.onDone = null; p0.close(); tracker.dispose(); tracker = null; begin(true); };
  };
  begin(!Rig.get()?.deviceId);
  return ctl;
}

function renderHome(el) {
  el.innerHTML = '';
  const rounds = Rounds.all().filter((r) => r.done);
  const shots = Shots.all();
  const rec = Records.get();
  const best = rounds.length ? Math.min(...rounds.map((r) => Object.values(r.scores).reduce((a, b) => a + b, 0) - r.holes.length * 3)) : null;
  const rig = Rig.get();
  const rigOk = rig && rig.deviceId && (rig.ballZone || rig.hitZone);
  const day = holeOfTheDay();
  const toPar = (v) => (v == null ? '—' : v === 0 ? 'E' : v > 0 ? '+' + v : String(v));

  // ── Portada: hoyo del día en 3D, en directo ──
  const stage = h('div', { class: 'hero-stage' });
  const playDay = () => nav('play', { mode: 'round', courseId: day.course.id, holes: [day.info.number], tee: Settings.data.tee, source: Settings.data.shotSource, game: 'stroke', players: [Settings.data.playerName || 'Jugador'] });
  const hero = h('section', { class: 'hero2' },
    stage,
    h('div', { class: 'hero-shade' }),
    h('header', { class: 'hero-top' },
      h('div', { class: 'wordmark' }, h('span', { class: 'mark' }), h('span', {}, 'CARRY')),
      h('button', { class: 'btn icon glass', 'aria-label': 'Ajustes', onclick: () => nav('settings') }, icon('gear'))),
    h('div', { class: 'hero-copy' },
      h('div', { class: 'eyebrow' }, h('i', { class: 'live' }), 'Hoyo del día'),
      h('h1', {}, day.course.name),
      h('p', { class: 'hero-sub num' }, `Hoyo ${day.info.number} · ${ARCH[day.info.arch]?.name || 'Par 3'} · ${Units.d(day.info.length * (TEES[Settings.data.tee]?.scale || 1), 0)} ${Units.dl()}`),
      h('div', { class: 'hero-actions' },
        h('button', { class: 'btn primary xl', onclick: () => { Settings.set('lastCourse', day.course.id); nav('courses'); } }, icon('play'), 'Jugar'),
        h('button', { class: 'btn glass xl', onclick: playDay }, 'Este hoyo'))),
  );

  const metric = (v, k) => h('div', { class: 'metric' }, h('b', { class: 'num' }, v), h('span', {}, k));
  const tile = (cls, ic, title, sub, onclick) => h('button', { class: 'mtile ' + cls, onclick }, h('span', { class: 'mt-ic' }, icon(ic)), h('b', {}, title), h('small', {}, sub));
  const rowLink = (ic, title, sub, onclick) => h('button', { class: 'linkrow', onclick }, h('span', { class: 'lr-ic' }, icon(ic)), h('span', { class: 'lr-t' }, title, sub ? h('small', {}, sub) : null), icon('chev', 'lr-chev'));

  const recRow = h('span', { style: 'display:none' });
  const body = h('div', { class: 'home-body' },
    h('button', { class: 'rigchip' + (rigOk ? ' ok' : ''), onclick: () => nav('setup') },
      h('i', { class: 'dot' }),
      h('span', {}, rigOk ? `Trípode listo · ${rig.label || 'cámara'}${rig.fps ? ' · ' + rig.fps + ' fps' : ''}` : 'Prepara la cámara y el trípode'),
      icon('chev', 'lr-chev')),
    h('div', { class: 'metrics' },
      metric(shots.length, 'golpes'), metric(rounds.length, 'rondas'), metric(toPar(best), 'mejor ronda'), metric(rec.aces.length, rec.aces.length === 1 ? 'hoyo en uno' : 'hoyos en uno')),
    h('div', { class: 'mtiles' },
      tile('t-lm', 'radar', 'Launch Monitor', 'Velocidad, salida, carry', () => nav('lm')),
      tile('t-play', 'course', 'Campos', `${COURSES.length} campos · ${COURSES.length * 18} hoyos`, () => nav('courses')),
      tile('t-range', 'target', 'Prácticas', 'Dianas de 50 a 240 m', () => nav('play', { mode: 'range', source: Settings.data.shotSource })),
      tile('t-stats', 'stats', 'Mis datos', 'Distancias por palo', () => nav('stats'))),
    h('div', { class: 'linklist' },
      rowLink('tripod', 'Preparar cámara y trípode', rigOk ? 'Repite si mueves el trípode' : 'Solo la primera vez · guiado por voz', () => nav('setup')),
      rowLink('book', 'Cómo usar CARRY', 'Paso a paso, con dibujos', () => nav('guide')),
      rowLink('download', 'Instalar en el iPhone', 'Pantalla completa y sin conexión', () => showInstallHelp()),
      recRow),
    h('footer', { class: 'home-foot2' }, h('span', { class: 'mark sm' }), 'CARRY · Launch monitor y simulador par 3'),
  );
  const page = h('div', { class: 'home2' }, hero, body);
  // golpes grabados: mandármelos es lo que más mejora la lectura con tus golpes reales
  Recorder.count().then((n) => {
    if (!n || !recRow.isConnected) return;
    recRow.replaceWith(rowLink('spark', `Enviar ${n} golpe${n === 1 ? '' : 's'} grabado${n === 1 ? '' : 's'}`, 'Mándame el archivo y afino la lectura con tus golpes', async () => {
      const r = await Recorder.share();
      toast(r === 'shared' ? 'Enviado. ¡Gracias!' : r === 'downloaded' ? 'Archivo guardado en Descargas' : r === 'empty' ? 'No hay golpes grabados' : 'Cancelado', 2400);
    }));
  });
  el.append(page);
  // entrada escalonada
  [...body.children].forEach((c, i) => { c.style.animationDelay = `${120 + i * 60}ms`; c.classList.add('rise'); });
  const hh = new HomeHero(stage);
  hh.start().catch((e) => console.warn('portada 3D', e));
  return { unmount() { hh.dispose(); } };
}

// ── Miniatura procedural para cada campo ──
function paintCourseArt(canvas, course) {
  const th = THEMES[course.theme];
  const w = (canvas.width = 640), hh = (canvas.height = 300);
  const g = canvas.getContext('2d');
  const SKY = {
    midday: ['#5d9fe0', '#cfe6f6'], morning: ['#8fb4d6', '#f2e6d8'], afternoon: ['#6fa8dc', '#e2eef4'],
    golden: ['#5b7fb8', '#f7c98c'], sunset: ['#3d4f86', '#ff9e63'], overcast: ['#8e9aa6', '#d2d8dc'],
  };
  const [s1, s2] = SKY[course.time] || SKY.afternoon;
  const sky = g.createLinearGradient(0, 0, 0, hh * 0.7);
  sky.addColorStop(0, s1); sky.addColorStop(1, s2);
  g.fillStyle = sky; g.fillRect(0, 0, w, hh);
  // sol
  const tm = TIMES[course.time] || TIMES.afternoon;
  if (course.time !== 'overcast') {
    const sy = 190 - tm.elevation * 2.4, sxp = w * (0.15 + ((tm.azimuth % 360) / 360) * 0.7);
    const sg = g.createRadialGradient(sxp, sy, 0, sxp, sy, 90);
    sg.addColorStop(0, 'rgba(255,250,230,0.95)'); sg.addColorStop(0.12, 'rgba(255,230,170,0.6)'); sg.addColorStop(1, 'rgba(255,220,160,0)');
    g.fillStyle = sg; g.fillRect(0, 0, w, hh);
  }
  const n = makeNoise(course.seed);
  const r = rng(course.seed + 'art');
  // nubes
  g.fillStyle = course.time === 'sunset' ? 'rgba(255,190,150,0.5)' : 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 6 * (tm.clouds + 0.3); i++) { const x = r() * w, y = 20 + r() * 80; for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + k * 18 - 40, y + Math.sin(k) * 5, 30 + r() * 20, 10 + r() * 6, 0, 0, 7); g.fill(); } }
  const layer = (base, amp, col, sc, opts = {}) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, hh);
    for (let x = 0; x <= w; x += 6) {
      let y = Math.abs(n.fbm(x / sc, base, 3)) * amp + n.perlin(x / (sc * 0.4), 2) * amp * 0.3;
      if (opts.mesa) y = Math.min(y, amp * 0.55);
      if (opts.volcano) y = Math.max(y * 0.4, amp * Math.max(0, 1 - Math.abs(x - w * 0.3) / 150));
      g.lineTo(x, base - y);
    }
    g.lineTo(w, hh); g.fill();
  };
  const mt = th.mountains;
  if (mt.h > 0) {
    const mc = '#' + mt.color.toString(16).padStart(6, '0');
    layer(175, Math.min(140, mt.h * 0.45), mc, 160, { mesa: mt.mesa, volcano: mt.volcano });
    if (mt.snow) { g.save(); g.globalCompositeOperation = 'source-atop'; g.restore(); }
  }
  if (th.ocean) { g.fillStyle = course.theme === 'tropical' ? '#1f8796' : '#2c6478'; g.fillRect(0, 172, w, 40); }
  const c = th.colors;
  const rgb = (a, k = 1) => `rgb(${a[0] * k | 0},${a[1] * k | 0},${a[2] * k | 0})`;
  layer(206, 30, rgb(c.ob), 120);
  layer(232, 18, rgb(c.deep), 200);
  // lámina de agua según el estilo
  if ((course.arch && course.arch.lake) || ['sakura', 'desert'].includes(course.theme)) { g.fillStyle = '#2f6f80'; g.beginPath(); g.ellipse(w * 0.55, 270, 170, 18, 0, 0, 7); g.fill(); }
  g.fillStyle = rgb(c.fairway);
  g.beginPath(); g.ellipse(w * 0.62, 262, 200, 24, -0.04, 0, 7); g.fill();
  g.fillStyle = rgb(c.green);
  g.beginPath(); g.ellipse(w * 0.7, 250, 70, 14, 0, 0, 7); g.fill();
  g.fillStyle = rgb(c.bunker);
  g.beginPath(); g.ellipse(w * 0.58, 258, 26, 7, 0.1, 0, 7); g.fill();
  g.beginPath(); g.ellipse(w * 0.81, 254, 16, 5, -0.1, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.72, 250); g.lineTo(w * 0.72, 200); g.stroke();
  g.fillStyle = '#e0262b'; g.beginPath(); g.moveTo(w * 0.72, 200); g.lineTo(w * 0.72 + 26, 207); g.lineTo(w * 0.72, 214); g.fill();
  // árboles con la paleta del tema
  const kind = th.trees[0];
  const pal = (th.leaf && (th.leaf[kind] || th.leaf.default)) || [[40, 80, 40]];
  for (let i = 0; i < 30; i++) {
    const x = r() * w, y = 206 + r() * 22, s = 9 + r() * 14;
    const lc = pal[Math.floor(r() * pal.length)];
    g.fillStyle = rgb(lc, 0.85);
    const k = th.trees[Math.floor(r() * th.trees.length)];
    if (k === 'pine' || k === 'fir' || k === 'larch') { g.beginPath(); g.moveTo(x, y - s * 2.6); g.lineTo(x + s * 0.7, y); g.lineTo(x - s * 0.7, y); g.fill(); }
    else if (k === 'cypress') { g.beginPath(); g.ellipse(x, y - s * 1.2, s * 0.3, s * 1.3, 0, 0, 7); g.fill(); }
    else if (k === 'palm') { g.strokeStyle = '#6b5a40'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 4, y - s, x + 2, y - s * 2); g.stroke(); for (let f = 0; f < 6; f++) { g.beginPath(); g.ellipse(x + 2 + Math.cos(f) * s * 0.5, y - s * 2 + Math.sin(f) * 3, s * 0.55, 2.5, f, 0, 7); g.fill(); } }
    else if (k === 'gorse') { if (i % 3) continue; g.beginPath(); g.ellipse(x, y, s * 0.8, s * 0.4, 0, 0, 7); g.fill(); }
    else if (k === 'cactus') { g.fillRect(x - 2, y - s * 1.6, 4, s * 1.6); g.fillRect(x - 7, y - s, 4, s * 0.5); g.fillRect(x + 3, y - s * 1.2, 4, s * 0.6); }
    else { const sq = k === 'cherry' || k === 'umbrella' ? 0.6 : 1; g.fillStyle = '#4a3828'; g.fillRect(x - 1.5, y - s * 0.8, 3, s * 0.8); g.fillStyle = rgb(lc, 0.85); g.beginPath(); g.ellipse(x, y - s, s * (k === 'umbrella' ? 1.5 : 1.05), s * sq, 0, 0, 7); g.fill(); }
  }
  // tinte de la luz
  if (course.time === 'sunset' || course.time === 'golden') { g.fillStyle = course.time === 'sunset' ? 'rgba(255,120,60,0.16)' : 'rgba(255,180,90,0.1)'; g.fillRect(0, 0, w, hh); }
  if (course.time === 'morning') { const mg = g.createLinearGradient(0, 160, 0, 260); mg.addColorStop(0, 'rgba(240,240,245,0)'); mg.addColorStop(1, 'rgba(240,240,245,0.35)'); g.fillStyle = mg; g.fillRect(0, 160, w, 100); }
}

function renderCourses(el) {
  el.innerHTML = '';
  let sel = Settings.data.lastCourse || COURSES[0].id;
  let holesMode = 'all', tee = Settings.data.tee, source = Settings.data.shotSource, singleHole = 1, game = Settings.data.game || 'stroke';
  let players = (Settings.data.players && Settings.data.players.length ? Settings.data.players : [Settings.data.playerName || 'Jugador']).slice(0, 4);
  const playersBox = h('div', {});
  const renderPlayers = () => {
    playersBox.innerHTML = '';
    players.forEach((name, i) => {
      const inp = h('input', { type: 'text', value: name, maxlength: 14, placeholder: `Jugador ${i + 1}`, style: 'max-width:none;flex:1' });
      inp.oninput = () => { players[i] = inp.value; Settings.set('players', players.slice()); };
      playersBox.append(h('div', { class: 'row' }, h('span', { style: `width:12px;height:12px;border-radius:50%;background:${PCOLORS[i]};flex:none` }), inp,
        players.length > 1 ? h('button', { class: 'btn small', onclick: () => { players.splice(i, 1); Settings.set('players', players.slice()); renderPlayers(); } }, '✕') : null));
    });
    if (players.length < 4) playersBox.append(h('button', { class: 'row', style: 'width:100%;color:#3ddc84;font-weight:700', onclick: () => { players.push(`Jugador ${players.length + 1}`); Settings.set('players', players.slice()); renderPlayers(); } }, '＋ Añadir jugador'));
  };
  renderPlayers();
  // ── Carrusel de campos con su hoyo más bonito en 3D ──
  const list = h('div', { class: 'cc-rail' });
  const detail = h('div', { class: 'cc-detail' });
  const cards = new Map();
  const renderDetail = () => {
    const c = COURSES.find((x) => x.id === sel) || COURSES[0];
    const L = courseLayout(c);
    const total = L.holes.reduce((a, x) => a + x.length, 0) * TEES[tee].scale;
    const archs = [...new Set(L.holes.map((x) => x.arch))];
    detail.innerHTML = '';
    detail.append(
      h('div', { class: 'cc-stats' },
        h('div', {}, h('b', { class: 'num' }, '54'), h('span', {}, 'par')),
        h('div', {}, h('b', { class: 'num' }, Units.d(total, 0)), h('span', {}, Units.dl() + ' totales')),
        h('div', {}, h('b', {}, c.rating), h('span', {}, 'dificultad')),
        h('div', {}, h('b', {}, TIMES[c.time].label), h('span', {}, 'luz'))),
      h('p', { class: 'cc-desc' }, c.desc),
      h('div', { class: 'archs' }, ...archs.map((k) => h('span', { class: 'chip' }, ARCH[k].name))));
    for (const [id, el2] of cards) el2.classList.toggle('sel', id === sel);
  };
  for (const c of COURSES) {
    const cv = h('canvas');
    const img = h('img', { class: 'cc-img', alt: '' });
    const card = h('button', { class: 'cc-card' + (c.id === sel ? ' sel' : ''), onclick: () => { sel = c.id; Settings.set('lastCourse', sel); renderDetail(); card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); } },
      cv, img, h('div', { class: 'cc-shade' }),
      h('div', { class: 'cc-info' }, h('span', { class: 'cc-theme' }, THEMES[c.theme].label), h('h3', {}, c.name)));
    paintCourseArt(cv, c);
    cards.set(c.id, card);
    list.append(card);
  }
  // miniaturas reales en orden: primero la elegida
  const order = [COURSES.find((x) => x.id === sel), ...COURSES.filter((x) => x.id !== sel)].filter(Boolean);
  let alive = true;
  (async () => {
    for (const c of order) {
      if (!alive || !el.isConnected) break;
      const url = await courseThumb(c).catch(() => null);
      const card = cards.get(c.id);
      if (url && card) { const im = card.querySelector('.cc-img'); im.onload = () => im.classList.add('on'); im.src = url; }
    }
  })();
  const renderList = () => renderDetail();
  renderDetail();
  requestAnimationFrame(() => cards.get(sel)?.scrollIntoView({ inline: 'center', block: 'nearest' }));
  const holeSel = h('input', { type: 'number', min: 1, max: 18, value: 1, style: 'width:70px' });
  const camBox = h('div', { class: source === 'camera' ? '' : 'hidden' },
    h('div', { class: 'section' }, 'Bola real con la cámara'),
    h('div', { class: 'list' },
      row('Cámara', seg([['front', 'Frontal'], ['ultra', 'Trasera 0,5×']], Settings.data.simLens, (v) => Settings.set('simLens', v)), 'Frontal: ves el campo en la pantalla mientras golpeas. Trasera: más precisa, te canta los datos por voz'),
      row('Mano', seg([['right', 'Diestro'], ['left', 'Zurdo']], Settings.data.targetDir, (v) => Settings.set('targetDir', v))),
      row('Armar cada golpe', seg([['auto', 'Automático'], ['off', 'Siempre']], Settings.data.armMode === 'off' ? 'off' : 'auto', (v) => Settings.set('armMode', v)), 'Automático: lista cuando la bola lleva un segundo quieta; mover la bola no cuenta como golpe'),
      row('Palo automático', toggle(Settings.data.autoClub, (v) => Settings.set('autoClub', v)), 'Apagado (recomendado): el caddie elige el palo por la distancia y te lo dice antes de cada golpe. Encendido: lo intenta deducir por el ángulo de salida (experimental)'),

      row('Dirección izq./der.', seg([['straight', 'Recta'], ['camera', 'Estimada']], Settings.data.dirMode, (v) => Settings.set('dirMode', v)), 'Con una sola cámara frontal la dirección es aproximada (experimental)'),
    ),
  );
  holeSel.oninput = () => (singleHole = +holeSel.value);
  el.append(h('div', { class: 'scroll cc-page' },
    h('div', { class: 'topbar' }, h('button', { class: 'btn icon', onclick: () => nav('home') }, icon('back')), h('h2', {}, 'Elegir campo')),
    list,
    detail,
    h('div', { class: 'section' }, 'Jugadores (por turnos con la misma cámara)'),
    h('div', { class: 'list' }, playersBox),
    h('div', { class: 'section' }, 'Partida'),
    h('div', { class: 'list' },
      row('Modo de juego', seg([['stroke', 'Stroke play'], ['ctp', 'Más cerca de bandera']], game, (v) => { game = v; Settings.set('game', v); }), 'Más cerca: un golpe por hoyo, gana quien la deje más cerca'),
      row('Hoyos', seg([['all', '18'], ['front', 'Ida 1–9'], ['back', 'Vuelta 10–18'], ['one', 'Uno']], holesMode, (v) => (holesMode = v))),
      row('Hoyo (modo uno)', holeSel),
      row('Barras de salida', select(Object.entries(TEES).map(([k, t]) => [k, `${t.label} (${Math.round(t.scale * 100)}%)`]), tee, (v) => { tee = v; Settings.set('tee', v); renderList(); })),
      row('Cómo juegas', select([['camera', 'Bola real · el iPhone lee cada golpe'], ['swing', 'Swing virtual en pantalla'], ['manual', 'Datos manuales']], source, (v) => { source = v; Settings.set('shotSource', v); camBox.classList.toggle('hidden', v !== 'camera'); })),
      row('Viento', seg([['calm', 'Calma'], ['auto', 'Normal'], ['strong', 'Fuerte']], Settings.data.windMode, (v) => Settings.set('windMode', v))),
      row('Velocidad de green', seg([[8, 'Lento'], [10, 'Medio'], [12, 'Rápido']], Settings.data.stimp, (v) => Settings.set('stimp', +v)), 'Stimp 8 · 10 · 12'),
      row('En el green', seg([['auto', 'Putts auto'], ['gimme', 'Gimme'], ['screen', 'Patear en pantalla']], Settings.data.puttMode, (v) => Settings.set('puttMode', v)), 'Putts auto: se juegan solos según la distancia (estadística real) · Gimme: al llegar al green, 1 putt'),
      row('Dada a partir de', seg([[0.8, '0,8 m'], [1.5, '1,5 m'], [2.5, '2,5 m'], [4, '4 m']], Settings.data.gimme, (v) => Settings.set('gimme', +v)), 'Dentro de esta distancia el putt se da'),
      row('Sobrevuelo del hoyo', toggle(Settings.data.flyover, (v) => Settings.set('flyover', v))),
    ),
    camBox,
    h('div', { style: 'height:84px' }),
  ), h('div', { class: 'cta-bar' }, h('button', { class: 'btn primary xl block', onclick: () => {
      unlockAudio();
      const holes = holesMode === 'front' ? [1, 2, 3, 4, 5, 6, 7, 8, 9] : holesMode === 'back' ? [10, 11, 12, 13, 14, 15, 16, 17, 18] : holesMode === 'one' ? [Math.min(18, Math.max(1, singleHole))] : Array.from({ length: 18 }, (_, i) => i + 1);
      nav('play', { mode: 'round', courseId: sel, holes, tee, source, game, players: players.map((x, i) => x.trim() || `Jugador ${i + 1}`) });
    } }, icon('flag'), 'Salir al tee')));
  return { unmount() { alive = false; } };
}

function renderSettings(el) {
  const D = Settings.data;
  el.innerHTML = '';
  const bagBox = h('div', { class: 'clubs', style: 'flex-wrap:wrap;padding:12px' });
  const renderBag = () => {
    bagBox.innerHTML = '';
    for (const id of CLUB_IDS) {
      const on = D.bag.includes(id);
      bagBox.append(h('button', { class: on ? 'on' : '', onclick: () => { D.bag = on ? D.bag.filter((x) => x !== id) : CLUB_IDS.filter((x) => D.bag.includes(x) || x === id); if (!D.bag.includes('PT')) D.bag.push('PT'); Settings.save(); renderBag(); renderGap(); } }, id));
    }
  };
  const gapBox = h('div', {});
  const renderGap = () => {
    const g = Settings.gapping({});
    gapBox.innerHTML = '';
    gapBox.append(h('table', { class: 'dtable' }, h('tr', {}, h('th', {}, 'Palo'), h('th', {}, `Carry ${Units.dl()}`), h('th', {}, `Total ${Units.dl()}`), h('th', {}, 'Altura')),
      ...g.filter((r) => D.bag.includes(r.id)).map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, Units.d(r.carry, 0)), h('td', {}, Units.d(r.total, 0)), h('td', {}, Units.d(r.height, 0))))));
  };
  const spdLabel = h('span', { class: 'num' });
  const updSpd = () => (spdLabel.textContent = `${D.driverMph} mph · ${Math.round(D.driverMph * 1.609)} km/h`);
  updSpd();
  const spd = h('input', { type: 'range', min: 60, max: 125, step: 1, value: D.driverMph });
  spd.oninput = () => { D.driverMph = +spd.value; updSpd(); };
  spd.onchange = () => { Settings.save(); renderGap(); };
  const sk = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: D.skill });
  sk.onchange = () => { D.skill = +sk.value; Settings.save(); };
  el.append(h('div', { class: 'scroll' },
    h('div', { class: 'topbar' }, h('button', { class: 'btn icon', onclick: () => nav('home') }, icon('back')), h('h2', {}, 'Ajustes')),
    h('div', { class: 'section' }, 'Unidades'),
    h('div', { class: 'list' },
      row('Distancia', seg([['m', 'Metros'], ['yd', 'Yardas']], D.distUnit, (v) => Settings.set('distUnit', v))),
      row('Velocidad', seg([['kmh', 'km/h'], ['mph', 'mph'], ['ms', 'm/s']], D.speedUnit, (v) => Settings.set('speedUnit', v))),
      row('Temperatura del aire', select([[5, '5 °C'], [12, '12 °C'], [21, '21 °C'], [28, '28 °C'], [35, '35 °C']], D.tempC, (v) => Settings.set('tempC', +v)), 'Afecta a la densidad del aire'),
    ),
    h('div', { class: 'section' }, 'Jugador'),
    h('div', { class: 'list' },
      row('Mano', seg([['R', 'Diestro'], ['L', 'Zurdo']], D.handed, (v) => { Settings.set('handed', v); Settings.set('targetDir', v === 'R' ? 'right' : 'left'); })),
      row(h('span', {}, 'Velocidad de swing de referencia ', h('br'), spdLabel), spd, 'Escala la velocidad de todos los palos en el swing virtual'),
      row('Nivel (dispersión)', sk, 'Izquierda: principiante · derecha: profesional'),
      row('Firmeza del campo', seg([[0.75, 'Blando'], [1, 'Normal'], [1.25, 'Firme']], D.firmness, (v) => Settings.set('firmness', +v))),
    ),
    h('div', { class: 'section' }, 'Bolsa de palos'),
    h('div', { class: 'list' }, bagBox),
    h('div', { class: 'section' }, 'Distancias de tu bolsa (swing virtual, sin viento)'),
    h('div', { class: 'list', style: 'padding:4px 6px' }, gapBox),
    h('div', { class: 'section' }, 'Sonido'),
    h('div', { class: 'list' },
      row('Efectos de sonido', toggle(D.sound, (v) => { Settings.set('sound', v); setSoundEnabled(v); })),
      row('Voz con los resultados', toggle(D.voice, (v) => { Settings.set('voice', v); setVoice(v); })),
      row('Tipo de voz', seg([['rec', 'Grabada'], ['ios', 'iPhone']], D.voiceEngine === 'ios' ? 'ios' : 'rec', (v) => { Settings.set('voiceEngine', v); setVoiceEngine(v); testVoice(); }), 'Grabada (recomendada): suena siempre, más alta y también con el iPhone en silencio'),
      row('Probar voz', h('button', { class: 'btn small primary', onclick: () => testVoice() }, 'Probar'), 'Si no oyes nada: sube el volumen con los botones laterales'),
    ),
    h('div', { class: 'section' }, 'Datos'),
    h('div', { class: 'list' },
      row('Diagnóstico de cámara', h('button', { class: 'btn small primary', onclick: () => nav('diag') }, 'Abrir'), 'Ver qué ve el iPhone, copiar un informe y enviar los golpes grabados'),
      row('Armar cada golpe', seg([['auto', 'Automático'], ['off', 'Siempre']], Settings.data.armMode === 'off' ? 'off' : 'auto', (v) => Settings.set('armMode', v)), 'Automático (recomendado): lista cuando la bola lleva un segundo quieta'),
      row('Grabar golpes', toggle(Settings.data.recordShots !== false, (v) => Settings.set('recordShots', v)), 'Guarda los fotogramas de los últimos 60 golpes para poder revisarlos y mejorar la lectura'),
      row('Exportar todos los golpes (CSV)', h('button', { class: 'btn small', onclick: () => exportCSV(Shots.all()) }, 'Exportar')),
      row('Borrar golpes guardados', h('button', { class: 'btn small', onclick: () => { if (confirm('¿Borrar todos los golpes guardados?')) { Shots.clear(); toast('Golpes borrados'); } } }, 'Borrar')),
      row('Restablecer ajustes', h('button', { class: 'btn small', onclick: () => { if (confirm('¿Restablecer todos los ajustes?')) { Settings.reset(); renderSettings(el); } } }, 'Restablecer')),
    ),
    h('p', { class: 'small muted center mt' }, 'CARRY 1.0 · física con arrastre/sustentación por número de Reynolds y spin, viento con perfil de altura y botes con modelo de cráter.'),
  ));
  renderBag(); renderGap();
}

function emptyState(ic, title, text, cta, onclick) {
  return h('div', { class: 'empty2' }, h('span', { class: 'e-ic' }, icon(ic)), h('b', {}, title), h('p', {}, text), cta ? h('button', { class: 'btn small primary', onclick }, cta) : null);
}

function recordsBlock() {
  const R = Records.get();
  const best = Object.entries(R.best).map(([k, v]) => {
    const [cid] = k.split(':');
    const c = COURSES.find((x) => x.id === cid);
    const par = v.holes * 3;
    const d = v.strokes - par;
    return h('div', { class: 'row' }, h('div', { class: 'lbl' }, c ? c.name : cid, h('small', {}, `${v.holes} hoyos · ${v.player} · ${fmtDate(v.ts)}`)), h('div', { class: 'num', style: 'font-size:20px;font-weight:800' }, v.strokes, h('span', { class: 'small muted' }, ` (${d === 0 ? 'E' : d > 0 ? '+' + d : d})`)));
  });
  const cnt = R.counts || {};
  return h('div', {},
    h('div', { class: 'section' }, 'Récords'),
    h('div', { class: 'metrics' },
      ...[['Ases', R.aces.length], ['Eagles', cnt.eagles || 0], ['Birdies', cnt.birdies || 0], ['Pares', cnt.pars || 0]].map(([k, v]) => h('div', { class: 'metric' }, h('b', { class: 'num' }, v), h('span', {}, k)))),
    R.aces.length ? h('div', { class: 'list mt' }, ...R.aces.slice().reverse().map((a) => h('div', { class: 'row' }, h('span', { class: 'lr-ic', style: 'color:#ffb020' }, icon('trophy')), h('div', { class: 'lbl' }, `${a.course} · hoyo ${a.hole}`, h('small', {}, `${a.player} · ${a.dist} m · ${a.club} · ${fmtDate(a.ts)}`))))) : null,
    best.length ? h('div', { class: 'list mt' }, ...best) : h('p', { class: 'small muted' }, 'Termina una vuelta completa (9 o 18 hoyos) para guardar tu mejor resultado en cada campo.'),
  );
}

function renderStats(el) {
  el.innerHTML = '';
  const shots = Shots.all();
  const rounds = Rounds.all().filter((r) => Object.keys(r.scores).length).reverse();
  const by = {};
  for (const s of shots) if (s.club) (by[s.club] ||= []).push(s);
  const order = CLUB_IDS.filter((c) => by[c]);
  const c1 = h('canvas', { class: 'chart' }), c2 = h('canvas', { class: 'chart', style: 'height:260px' });
  let filter = order[0] || null;
  const chartBox = h('div', {}, c1, h('div', { class: 'mt' }), c2);
  const chips = h('div', { class: 'clubs', style: 'margin:8px 0' });
  const draw = () => {
    chips.innerHTML = '';
    for (const id of ['ALL', ...order]) chips.append(h('button', { class: (filter || 'ALL') === id ? 'on' : '', onclick: () => { filter = id === 'ALL' ? null : id; draw(); } }, id === 'ALL' ? 'Todos' : id));
    const sel = (filter ? by[filter] : shots).filter((s) => s.traj).slice(-80);
    requestAnimationFrame(() => { drawSide(c1, sel, { colorBy: filter ? null : 'club' }); drawTop(c2, sel, { colorBy: filter ? null : 'club' }); });
  };
  el.append(h('div', { class: 'scroll' },
    h('div', { class: 'topbar' }, h('button', { class: 'btn icon', onclick: () => nav('home') }, icon('back')), h('h2', {}, 'Mis datos')),
    h('div', { class: 'section' }, 'Distancias por palo'),
    order.length ? h('div', { class: 'list', style: 'overflow-x:auto' }, h('table', { class: 'dtable' },
      h('tr', {}, h('th', {}, 'Palo'), h('th', {}, 'N'), h('th', {}, `Bola ${Units.sl()}`), h('th', {}, 'Salida'), h('th', {}, `Carry`), h('th', {}, '±'), h('th', {}, 'Total'), h('th', {}, 'Altura')),
      ...order.map((c) => { const a = by[c]; return h('tr', {}, h('td', {}, h('span', { style: `color:${clubColor(c)};font-weight:700` }, c)), h('td', {}, a.length), h('td', {}, Units.s(mean(a.map((s) => s.ballSpeed)))), h('td', {}, mean(a.map((s) => s.vla)).toFixed(1)), h('td', {}, Units.d(mean(a.map((s) => s.carry)))), h('td', {}, Units.d(std(a.map((s) => s.carry)))), h('td', {}, Units.d(mean(a.map((s) => s.total)))), h('td', {}, Units.d(mean(a.map((s) => s.height))))); }))) : emptyState('radar', 'Aún no hay golpes', 'Cada bola que leas con el Launch Monitor o en el campo de prácticas aparece aquí: distancias por palo, dispersión y trayectorias.', 'Abrir Launch Monitor', () => nav('lm')),
    order.length ? h('div', {}, h('div', { class: 'section' }, 'Trayectorias y dispersión'), chips, chartBox) : null,
    recordsBlock(),
    h('div', { class: 'section' }, 'Rondas'),
    rounds.length ? h('div', { class: 'list' }, ...rounds.slice(0, 40).map((r) => {
      const strokes = Object.values(r.scores).reduce((a, b) => a + b, 0);
      const par = Object.keys(r.scores).length * 3;
      const d = strokes - par;
      return h('div', { class: 'row' }, h('div', { class: 'lbl' }, r.courseName, h('small', {}, `${fmtDate(r.startTs)} · ${Object.keys(r.scores).length} hoyos · barras ${TEES[r.tee]?.label || ''}${r.done ? '' : ' · sin terminar'}`)),
        h('div', { class: 'num', style: 'font-size:20px;font-weight:800' }, strokes, h('span', { class: 'small muted' }, ` (${d === 0 ? 'E' : d > 0 ? '+' + d : d})`)));
    })) : emptyState('course', 'Ninguna ronda todavía', 'Elige uno de los 12 campos y sal al tee.', 'Elegir campo', () => nav('courses')),
  ));
  if (order.length) draw();
}

function showInstallHelp() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  modal(h('div', {},
    h('h3', {}, standalone ? 'Ya está instalada ✓' : 'Instalar CARRY en el iPhone'),
    h('ol', { style: 'padding-left:20px;line-height:1.6' },
      h('li', {}, 'Abre esta página en ', h('b', {}, 'Safari'), '.'),
      h('li', {}, 'Pulsa el botón ', h('b', {}, 'Compartir'), ' (cuadrado con flecha).'),
      h('li', {}, 'Elige ', h('b', {}, '“Añadir a pantalla de inicio”'), ' y confirma.'),
      h('li', {}, 'Abre CARRY desde el icono: se verá a pantalla completa y funcionará sin conexión.'),
    ),
    h('p', { class: 'small muted' }, 'La cámara necesita que la app se sirva por HTTPS. Si pide permiso de cámara o movimiento, acéptalo.'),
  ));
}

// ── Intro: la bola dibuja su vuelo y aterriza; aparece la marca ──
function splash() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = h('div', { class: 'splash', html: `
    <svg class="sp-arc" viewBox="0 0 320 140" aria-hidden="true">
      <defs><linearGradient id="spg" x1="0" x2="1"><stop offset="0" stop-color="#ff5a1f" stop-opacity="0"/><stop offset="0.35" stop-color="#ff5a1f"/><stop offset="1" stop-color="#ffb020"/></linearGradient></defs>
      <path class="sp-trace" d="M20 128 C 90 -10, 210 -18, 288 116" fill="none" stroke="url(#spg)" stroke-width="3.5" stroke-linecap="round"/>
      <circle class="sp-ball" r="6.5" fill="#fff"/>
      <ellipse class="sp-land" cx="288" cy="122" rx="16" ry="3.5" fill="none" stroke="#ffb020" stroke-width="2"/>
    </svg>
    <div class="sp-word">${'CARRY'.split('').map((c, i) => `<span style="animation-delay:${0.78 + i * 0.06}s">${c}</span>`).join('')}</div>
    <div class="sp-tag">Launch monitor · Simulador par 3</div>` });
  document.body.append(el);
  // la bola sigue la curva (SMIL no es fiable en iOS: se mueve con JS)
  const path = el.querySelector('.sp-trace'), ball = el.querySelector('.sp-ball');
  const L = path.getTotalLength();
  path.style.strokeDasharray = L; path.style.strokeDashoffset = L;
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 820);
    const e = 1 - Math.pow(1 - t, 2.2);
    const p = path.getPointAtLength(L * e);
    ball.setAttribute('cx', p.x); ball.setAttribute('cy', p.y);
    path.style.strokeDashoffset = L * (1 - e);
    if (t < 1) requestAnimationFrame(step); else el.classList.add('landed');
  };
  requestAnimationFrame(step);
  setTimeout(() => el.classList.add('out'), 1750);
  setTimeout(() => el.remove(), 2400);
}

// Prueba de voz (desde un toque: así iOS deja sonar el audio)
function testVoice() {
  unlockAudio();
  setVoice(true);
  const go = () => {
    const ok = say('Prueba de voz. Lista. Hierro 7, a 140 metros. Golpea.', { interrupt: true });
    setTimeout(() => {
      const i = voiceInfo();
      toast(ok ? `Voz ${i.engine === 'ios' ? 'del iPhone' : 'grabada'} · audio ${i.ctx}${i.session !== 'n/d' ? ' · ' + i.session : ''}` : 'La voz está desactivada', 2600);
    }, 400);
    if (!Settings.data.voice) setVoice(false);
  };
  loadVoz().then(go, go);
}

// ── Arranque ──
function boot() {
  splash();
  setVoice(Settings.data.voice);
  setVoiceEngine(Settings.data.voiceEngine);
  setSoundEnabled(Settings.data.sound);
  // en cada toque: iOS suspende el audio al salir de la app y hay que reanudarlo
  document.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  document.addEventListener('touchend', unlockAudio, { capture: true, passive: true });
  document.addEventListener('click', unlockAudio, { capture: true, passive: true });
  // bloquear zoom por gesto
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());
  nav(Settings.data.seenGuide ? 'home' : 'guide');
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
boot();
void $; void clubById;
