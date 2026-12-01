// ─────────────────────────────────────────────────────────────
//  CARRY · Launch monitor por cámara (pantalla) + fuente de golpes
// ─────────────────────────────────────────────────────────────
import { h, $, Units, mean, std, fmtDate, clamp } from './util.js';
import { LiveTracker, VideoFileAnalyzer, LENSES } from './tracker.js';
import { Settings, Shots, newId } from './state.js';
import { shotFromMeasurement, storableShot } from './shotcalc.js';
import { modal, toast, tiles, seg, toggle, row, select, icon, sideFmt, countUp } from './ui.js';
import { drawSide, drawTop, clubColor } from './charts.js';
import { say, sfxStrike, unlockAudio, sfxBeep, isSpeaking, setVoice } from './audio.js';
import { CLUB_IDS, clubById } from './clubs.js';
import { Rig, KIND_FOV, classify } from './rig.js';
import { Preflight, chooseCameraWizard } from './preflight.js';
import { ShotCoach } from './coach.js';
import { ArmWatcher, drawArmZone } from './arm.js';
import { Recorder } from './recorder.js';

// Habla sin repetirse: un mensaje nuevo se dice cuando lleva un momento estable;
// el mismo se repite cada pocos segundos si sigue sin arreglarse
export class VoiceGate {
  constructor() { this.last = ''; this.lastT = 0; this.cand = ''; this.candT = 0; this.okSaid = false; this.rep = 0; }
  reset() { this.okSaid = false; this.last = ''; this.rep = 0; }
  push(text, isOk, once) {
    if (!text) return;
    const now = performance.now();
    if (text !== this.cand) { this.cand = text; this.candT = now; return; }
    if (now - this.candT < 700) return;
    if (isSpeaking()) return; // no cortar una frase (p. ej. el resultado del golpe)
    if (isOk) { if (!this.okSaid && say(text, { interrupt: false })) { this.okSaid = true; this.last = text; this.lastT = now; } return; }
    this.okSaid = false;
    if (once && text === this.last) return;
    // el mismo aviso se repite cada vez más espaciado (8 s, 20 s, 45 s…): no dar la lata
    // mientras vas a por otra bola
    const gap = text === this.last ? [8000, 20000, 45000, 90000][Math.min(3, this.rep - 1)] : 0;
    if ((text !== this.last || now - this.lastT > gap) && say(text, { interrupt: false })) { this.rep = text === this.last ? this.rep + 1 : 1; this.last = text; this.lastT = now; }
  }
}

// Habla de los eventos de armado (pitido + voz)
export function armVoice(tracker, extraFn, canSpeak) {
  if (!tracker?.arm) return () => {};
  const speakReady = () => {
    beep();
    const x = extraFn ? extraFn() : '';
    const txt = `Lista${x ? '. ' + x : ''}. Golpea.`;
    // si la voz está ocupada (p. ej. diciendo el resultado), se intenta otra vez enseguida
    if (!say(txt, { interrupt: false })) setTimeout(() => { if (tracker.arm?.armed) say(txt, { interrupt: false }); }, 1800);
  };
  return tracker.arm.on((type) => {
    if (tracker.arm.quiet) return; // en la preparación habla la propia preparación
    if (type === 'armed') {
      // mientras vuela la bola anterior en pantalla se espera (el palo aún no es el del siguiente golpe)
      if (canSpeak && !canSpeak()) { tracker.arm.pendingVoice = speakReady; return; }
      speakReady();
    }
    else if (type === 'noball' && tracker.arm.mode === 'hand') say('Primero coloca la bola en la zona.', { interrupt: true });
    else if (type === 'timeout') say('Desarmado. Levanta la mano cuando estés listo.');
    // 'lost' (bola movida): en automático se vuelve a armar sola, sin decir nada
  });
}

// Arranca la cámara del montaje guardado (o pide elegir la mejor la primera vez)
export async function startRigTracker(video, opts = {}) {
  let rig = Rig.get();
  if (!rig || !rig.deviceId) {
    const r = await new Promise((res) => chooseCameraWizard(res));
    rig = Rig.get();
    if (!r && !rig) rig = { facing: 'environment', kind: 'ultra' };
  }
  // iOS puede cambiar el identificador de la cámara: buscarla por su nombre
  if (rig.deviceId && rig.rawLabel) {
    try {
      const cams = await LiveTracker.listCameras();
      if (cams.length && !cams.some((c) => c.deviceId === rig.deviceId)) {
        const same = cams.find((c) => c.label === rig.rawLabel);
        if (same) { rig = { ...rig, deviceId: same.deviceId }; Rig.save({ deviceId: same.deviceId }); }
      }
    } catch {}
  }
  const tracker = new LiveTracker(video, {
    workW: Settings.data.workW,
    detector: { targetDir: Settings.data.targetDir, estimateHLA: opts.estimateHLA ?? false, hfov: KIND_FOV[rig.kind] || 90 },
    onUpdate: opts.onUpdate, onShot: opts.onShot,
  });
  tracker.facing = rig.facing || 'environment';
  tracker.camLabel = rig.label || '';
  video.style.transform = tracker.facing === 'user' ? 'scaleX(-1)' : '';
  try { await tracker.start({ deviceId: rig.deviceId, facing: tracker.facing, height: rig.height && rig.height < 1000 ? 720 : 1080 }); }
  catch (e) {
    // la cámara guardada ya no existe: probar por orientación
    if (rig.deviceId && e.name !== 'NotAllowedError') { Rig.save({ deviceId: null }); await tracker.start({ facing: tracker.facing, height: 1080 }); }
    else throw e;
  }
  // comprobar qué cámara se abrió de verdad (por si iOS dio otra)
  const realKind = classify(tracker.camLabelRaw || '');
  if (realKind !== 'other' && rig.kind && realKind !== rig.kind) {
    tracker.log(`se abrió ${realKind} en vez de ${rig.kind}`);
    tracker.detector.cfg.hfov = KIND_FOV[realKind] || 90;
    tracker.lastWarning = 'Se ha abierto otra cámara distinta a la elegida: repite “Preparar cámara y trípode”.';
  }
  // zona de golpeo dibujada: solo se busca la bola ahí (nada de zapatillas ni ramas)
  if (rig.hitZone) tracker.detector.cfg.hitZoneN = rig.hitZone;
  // armado: no se lee ningún golpe hasta levantar la mano (o el modo elegido)
  tracker.arm = new ArmWatcher(tracker);
  tracker.detector.armedFn = () => tracker.arm.armed;
  // grabar cada golpe (leído o descartado) para poder revisarlo
  // (un poco después del impacto, para no dar tirones justo cuando sale la bola en pantalla)
  // la bola salió hacia el otro lado de la imagen: guardar la dirección buena y decirlo
  tracker.onFlip = (d) => { Settings.set('targetDir', d); toast('Dirección de salida corregida automáticamente', 3000); setTimeout(() => say('He corregido la dirección de salida.', { interrupt: false }), 3800); };
  // (los "solo se movió la bola" se guardan pocos: que no echen a los golpes de verdad)
  let quietRec = 0;
  if (Settings.data.recordShots !== false) tracker.onRecord = (T, m) => {
    if (m && !m.ok && m.rejected && !m.fast && !m.loud && ++quietRec > 5) return;
    setTimeout(() => Recorder.save(T, m), 1500);
  };
  // la bola siempre está en el mismo sitio: empezar a buscarla en su zona guardada
  if (rig.ballZone) {
    const apply = () => {
      if (!tracker.frameCount || tracker.frameCount < 2) return setTimeout(apply, 80);
      tracker.detector.cfg.expR = rig.ballZone.r * tracker.canvas.width;
      tracker.detector.cfg.zone = { x: rig.ballZone.x * tracker.canvas.width, y: rig.ballZone.y * tracker.canvas.height };
      tracker.detector.setSearchHint(rig.ballZone.x * tracker.canvas.width, rig.ballZone.y * tracker.canvas.height);
      tracker.zoneHint = { x: rig.ballZone.x, y: rig.ballZone.y };
    };
    apply();
  }
  return tracker;
}


const LM_TILES = ['ballSpeed', 'vla', 'carry', 'total', 'spin', 'height', 'clubSpeed', 'landAngle'];

// ── Guía de colocación del trípode ──
export function setupGuide() {
  const dirTxt = Settings.data.targetDir === 'right' ? 'hacia la derecha' : 'hacia la izquierda';
  return h('div', {},
    h('div', { class: 'grid2' },
      h('div', { html: `
<svg viewBox="0 0 320 200" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="320" height="200" rx="16" fill="#0d1a12"/>
  <path d="M20 120 H300" stroke="#ffb020" stroke-width="2" stroke-dasharray="6 6"/>
  <text x="300" y="112" fill="#ffb020" font-size="11" text-anchor="end" font-family="-apple-system">objetivo →</text>
  <circle cx="110" cy="120" r="6" fill="#fff"/>
  <text x="110" y="142" fill="#cfd" font-size="10" text-anchor="middle" font-family="-apple-system">bola</text>
  <g transform="translate(96,62)"><circle cx="14" cy="8" r="9" fill="#9ab"/><path d="M14 17 L14 48 M14 26 L-2 40 M14 26 L30 40" stroke="#9ab" stroke-width="5" stroke-linecap="round"/></g>
  <text x="110" y="52" fill="#9ab" font-size="10" text-anchor="middle" font-family="-apple-system">tú</text>
  <rect x="96" y="176" width="28" height="14" rx="3" fill="#ff5a1f"/>
  <path d="M110 176 L110 128" stroke="#ff5a1f" stroke-width="1.5" stroke-dasharray="3 4"/>
  <path d="M110 176 L40 128 M110 176 L180 128" stroke="rgba(255,90,31,0.5)" stroke-width="1"/>
  <text x="132" y="187" fill="#ffd2c0" font-size="10" font-family="-apple-system">iPhone en trípode · 1,5–2,5 m</text>
</svg>` }),
      h('ol', {},
        h('li', {}, h('b', {}, 'Vista frontal: '), 'trípode delante de ti, perpendicular a la línea de juego, a la altura de la bola (30–60 cm).'),
        h('li', {}, h('b', {}, 'Horizontal y nivelado: '), 'usa el nivel de burbuja de la pantalla. La bola sale ', h('b', {}, dirTxt), ' en la imagen (cámbialo en ajustes si eres zurdo o lo pones al revés).'),
        h('li', {}, h('b', {}, 'Lente 0,5× (ultra gran angular) '), 'y la bola en el primer tercio del encuadre, para que el vuelo cruce media pantalla.'),
        h('li', {}, h('b', {}, 'Buena luz y fondo oscuro '), 'detrás de la bola (hierba, red, pared). Evita el sol de frente al objetivo.'),
        h('li', {}, 'Toca la bola en la pantalla para fijarla. Cuando el indicador esté ', h('b', { style: 'color:#3ddc84' }, 'verde'), ', golpea.'),
      ),
    ),
    h('p', { class: 'small muted' }, 'Medido: velocidad de bola y ángulo de salida. Estimado (~): spin, velocidad de palo, smash y dirección, a partir del palo elegido. Para máxima precisión usa “Slow-mo”: graba a 240 fps con la cámara del iPhone y analiza el vídeo.'),
  );
}

// ═════════════════════════════════════════════════════════════
export class LaunchMonitor {
  constructor(root, nav) {
    this.root = root; this.nav = nav;
    this.session = newId();
    this.shots = [];
    this.club = Settings.data.lmClub || '7I';
  }

  mount() {
    const r = this.root;
    r.innerHTML = '';
    this.video = h('video', { playsinline: true, muted: true, autoplay: true });
    this.overlay = h('canvas', { class: 'lm-overlay' });
    this.tap = h('div', { class: 'tapzone' });
    this.pill = h('div', { class: 'pill glass search' }, h('span', { class: 'dot' }), h('span', {}, 'Cámara apagada'));
    this.meta = h('div', { class: 'lm-meta' }, '');
    this.levelEl = h('div', { class: 'level', title: 'Nivel' }, h('i'));
    // marcador de la sesión: leídos / a repetir (de un vistazo se ve si se pierde algo)
    this.tally = { ok: 0, bad: 0 };
    this.tallyEl = h('div', { class: 'pill glass lm-tally' }, '0 leídos');
    const top = h('div', { class: 'lm-top' },
      h('button', { class: 'btn icon glass', onclick: () => this.exit() }, icon('back')),
      this.pill, this.tallyEl, h('div', { class: 'sp' }), this.meta, this.levelEl,
      h('button', { class: 'btn glass small', onclick: () => this.openPreflight() }, 'Preparación'),
      h('button', { class: 'btn icon glass', onclick: () => this.openSettings() }, icon('gear')),
    );
    this.clubBar = h('div', { class: 'clubs' });
    this.renderClubs();
    this.tileBox = h('div', {}, tiles(LM_TILES, null));
    const actions = h('div', { class: 'lm-actions' },
      h('button', { class: 'btn glass', onclick: () => this.relocate() }, 'Recolocar'),
      h('button', { class: 'btn glass', onclick: () => this.openSlowmo() }, icon('video'), 'Slow-mo'),
      h('button', { class: 'btn glass', onclick: () => this.openSession() }, icon('list'), 'Sesión'),
      h('button', { class: 'btn glass', onclick: () => this.openFlight() }, icon('chart')),
    );
    const side = h('div', { class: 'lm-side' }, h('div', { class: 'lm-panel glass' }, this.clubBar), h('div', {}, this.tileBox), actions);
    this.guide = h('div', { class: 'guide' }, h('div', { class: 'inner' },
      h('div', { class: 'flex' }, h('button', { class: 'btn icon', onclick: () => this.exit() }, icon('back')), h('h2', { style: 'margin:0' }, 'Launch Monitor')),
      h('p', { class: 'muted', style: 'margin-top:0' }, 'Coloca el iPhone 17 Pro en el trípode y pon el móvil en horizontal.'),
      setupGuide(),
      h('div', { class: 'flex mt' },
        h('button', { class: 'btn primary flex1', onclick: () => this.startCamera() }, icon('cam'), 'Iniciar cámara'),
        h('button', { class: 'btn', onclick: () => this.openSlowmo() }, 'Analizar vídeo'),
      ),
    ));
    r.append(this.video, this.overlay, this.tap, top, side, this.guide);
    this.tap.addEventListener('pointerdown', (e) => this.onTap(e));
    this._onResize = () => this.drawOverlay();
    window.addEventListener('resize', this._onResize);
    this.state = null;
  }

  unmount() {
    if (this.pf) this.pf.close();
    this.stopCamera();
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('devicemotion', this._motion);
    this.root.innerHTML = '';
  }
  exit() { this.unmount(); this.nav('home'); }

  renderClubs() {
    this.clubBar.innerHTML = '';
    for (const id of CLUB_IDS) {
      const b = h('button', { class: id === this.club ? 'on' : '', onclick: () => { this.club = id; Settings.set('lmClub', id); this.renderClubs(); } }, id);
      this.clubBar.append(b);
    }
    requestAnimationFrame(() => { const on = this.clubBar.querySelector('.on'); on && on.scrollIntoView({ inline: 'center', block: 'nearest' }); });
  }

  async startCamera() {
    unlockAudio();
    if (!navigator.mediaDevices?.getUserMedia && !/fakecam/.test(location.search)) { toast('La cámara necesita HTTPS (abre la app desde su URL segura)'); return; }
    this.guide.classList.add('hidden');
    this.setPill('search', 'Iniciando cámara…');
    try {
      this.stopCamera();
      this.tracker = await startRigTracker(this.video, { estimateHLA: Settings.data.estimateHLA, onUpdate: (r) => this.onTrack(r), onShot: (shot, r) => this.onShot(shot, r) });
      this.camSettings = this.tracker.settings || {};
      this.offArm = armVoice(this.tracker, () => clubById(this.club).name);
      this.setPill('search', 'Buscando bola…');
      this.startLevel();
      this.openPreflight();
    } catch (e) {
      console.error(e);
      this.setPill('', 'Sin acceso a la cámara');
      toast(LiveTracker.explain(e), 5000);
      this.guide.classList.remove('hidden');
    }
  }
  openPreflight() {
    if (!this.tracker) return this.startCamera();
    this.pf = new Preflight({
      tracker: this.tracker, video: this.video, title: 'Preparación · Launch Monitor',
      onDone: () => { this.pf = null; this.coach = null; },
      onChangeCamera: () => { this.pf.close(); chooseCameraWizard((r) => { if (r) this.startCamera(); }); },
    });
  }
  stopCamera() { if (this.offArm) { this.offArm(); this.offArm = null; } if (this.tracker) { this.tracker.dispose(); this.tracker = null; } }

  startLevel() {
    const handler = (e) => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null) return;
      const ang = Math.atan2(g.x, g.y) * 57.3; // inclinación en el plano de la pantalla
      const near = Math.round(ang / 90) * 90;
      const roll = ang - near;
      const gl = Math.hypot(g.x, g.y, g.z) || 9.8;
      const pitch = Math.asin(clamp(g.z / gl, -1, 1)) * 57.3;
      this.level = { roll, pitch };
      const i = this.levelEl.firstChild;
      i.style.transform = `translate(${clamp(roll * 1.5, -13, 13)}px, ${clamp(-pitch * 1.5, -13, 13)}px)`;
      this.levelEl.classList.toggle('off', Math.abs(roll) > 2 || Math.abs(pitch) > 4);
    };
    this._motion = handler;
    const go = () => window.addEventListener('devicemotion', handler);
    if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
      this.levelEl.onclick = () => DeviceMotionEvent.requestPermission().then((p) => p === 'granted' && go()).catch(() => {});
      DeviceMotionEvent.requestPermission().then((p) => p === 'granted' && go()).catch(() => {});
    } else go();
  }

  setPill(cls, text) {
    this.pill.className = 'pill glass ' + cls;
    this.pill.lastChild.textContent = text;
  }

  onTap(e) {
    if (!this.tracker) return;
    const rect = this.video.getBoundingClientRect();
    const p = this.tracker.tapToWork(e.clientX - rect.left, e.clientY - rect.top, rect);
    this.tracker.detector.setSearchHint(p.x, p.y);
    this.hintScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top, t: performance.now() };
    this.setPill('search', 'Fijando bola…');
  }
  relocate() {
    if (!this.tracker) return this.startCamera();
    this.tracker.detector.reset();
    this.setPill('search', 'Buscando bola…');
  }

  onTrack(r) {
    this.state = r;
    const fps = r.fps ? Math.round(r.fps) : '–';
    const s = this.camSettings || {};
    this.meta.textContent = `${s.width || '?'}×${s.height || '?'} · ${fps} fps`;
    if ((r.state === 'searching' || r.state === 'ready') && !this.frozen && performance.now() - (this._coachT || 0) > 300) {
      this._coachT = performance.now();
      this.coach ||= new ShotCoach(this.tracker);
      this.gate ||= new VoiceGate();
      const ev = this.coach.evaluate();
      this.setPill(ev.level === 'ok' ? 'ready' : ev.level === 'alert' ? '' : 'search', ev.level === 'ok' ? '¡Listo! Golpea' : ev.title.charAt(0) + ev.title.slice(1).toLowerCase());
      if (!this.pf) this.gate.push(ev.voice, ev.level === 'ok', ev.once);
    }
    if (r.state === 'searching' || r.state === 'ready') { /* gestionado por el ayudante */ }
    else if (r.state === 'tracking') this.setPill('track', 'Impacto…');
    else if (r.state === 'cooldown' && !this.frozen) this.setPill('track', 'Calculando…');
    if (!this.frozen) this.drawOverlay();
  }

  drawOverlay(extra) {
    const c = this.overlay;
    const rect = this.video.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 2);
    if (c.width !== Math.round(rect.width * dpr)) { c.width = Math.round(rect.width * dpr); c.height = Math.round(rect.height * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, rect.width, rect.height);
    if (!this.tracker || !this.video.videoWidth) return;
    const d = this.tracker.detector;
    const T = (x, y) => this.tracker.workToScreen(x, y, rect);
    // guía de tercios
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1;
    const tl = T(0, 0), br = T(this.tracker.canvas.width, this.tracker.canvas.height);
    for (const f of [1 / 3, 2 / 3]) {
      g.beginPath(); g.moveTo(tl.x + (br.x - tl.x) * f, tl.y); g.lineTo(tl.x + (br.x - tl.x) * f, br.y); g.stroke();
      g.beginPath(); g.moveTo(tl.x, tl.y + (br.y - tl.y) * f); g.lineTo(br.x, tl.y + (br.y - tl.y) * f); g.stroke();
    }
    // zona de golpeo (solo se busca la bola ahí)
    const hz = d.cfg.hitZoneN;
    if (hz) {
      const cw = this.tracker.canvas.width, ch = this.tracker.canvas.height;
      const a = T(hz.x0 * cw, hz.y0 * ch), z = T(hz.x1 * cw, hz.y1 * ch);
      g.strokeStyle = 'rgba(61,220,132,0.55)'; g.lineWidth = 1.5; g.setLineDash([7, 5]);
      g.strokeRect(Math.min(a.x, z.x), Math.min(a.y, z.y), Math.abs(z.x - a.x), Math.abs(z.y - a.y)); g.setLineDash([]);
    }
    drawArmZone(g, this.tracker, T, { fs: 13 });
    if (this.hintScreen && performance.now() - this.hintScreen.t < 1200) {
      g.strokeStyle = 'rgba(255,176,32,0.9)'; g.lineWidth = 2;
      g.beginPath(); g.arc(this.hintScreen.x, this.hintScreen.y, 30, 0, 7); g.stroke();
    }
    const b = d.ball || d.cand;
    if (b) {
      const p = T(b.x, b.y);
      const rr = b.r * p.s;
      const ready = d.state === 'ready';
      g.strokeStyle = ready ? '#3ddc84' : '#ffb020'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(p.x, p.y, rr + 6, 0, 7); g.stroke();
      // ticks
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        g.beginPath(); g.moveTo(p.x + Math.cos(a) * (rr + 10), p.y + Math.sin(a) * (rr + 10)); g.lineTo(p.x + Math.cos(a) * (rr + 18), p.y + Math.sin(a) * (rr + 18)); g.stroke();
      }
      if (ready) {
        // cono de salida esperado
        const dir = Settings.data.targetDir === 'right' ? 1 : -1;
        g.strokeStyle = 'rgba(61,220,132,0.25)'; g.lineWidth = 1;
        for (const ang of [0, 15, 30, 45]) {
          const a = (ang * Math.PI) / 180;
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x + dir * Math.cos(a) * 400, p.y - Math.sin(a) * 400); g.stroke();
        }
        g.fillStyle = 'rgba(61,220,132,0.9)'; g.font = '700 11px -apple-system';
        g.fillText(`${(b.r * 2).toFixed(1)} px · ${(21.335 / b.r).toFixed(2)} mm/px`, p.x + rr + 14, p.y + rr + 18);
      }
    }
    if (extra) extra(g, T);
  }

  onShot(m, r) {
    if (m && m.relocated) { if (this.tracker) this.tracker.detector.cooldownUntil = 0; return; }
    if (m && !m.ok && m.rejected && !m.fast && !m.loud) { this.setPill('search', 'Bola movida'); return; } // nada rápido y alguien junto a la bola: solo se movió
    if (!m || !m.ok) {
      this.tally.bad++; this.updTally();
      this.setPill('', m?.reason || 'No se pudo leer el golpe');
      toast((m?.reason || 'Golpe no leído') + ' · no se ha guardado nada', 3200);
      say(m?.voice || 'No lo he leído. Repite el golpe.', { interrupt: true });
      if (this.gate) this.gate.reset();
      return;
    }
    this.registerMeasurement(m, 'camera');
    // congelar la imagen del vuelo con la trayectoria detectada
    this.frozen = true;
    const frame = m.frames?.[Math.min(m.frames.length - 1, (m.detections?.[m.detections.length - 1]?.fi ?? 0))];
    const tmp = document.createElement('canvas');
    if (frame?.rgba) { tmp.width = frame.w; tmp.height = frame.h; tmp.getContext('2d').putImageData(frame.rgba, 0, 0); }
    this.drawOverlay((g, T) => {
      if (frame?.rgba) {
        const a = T(0, 0), b = T(frame.w, frame.h);
        g.globalAlpha = 0.9; g.drawImage(tmp, a.x, a.y, b.x - a.x, b.y - a.y); g.globalAlpha = 1;
      }
      const o = T(m.ball.x, m.ball.y);
      g.strokeStyle = '#ff5a1f'; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath(); g.moveTo(o.x, o.y);
      for (const d of m.detections) { const p = T(d.x, d.y); g.lineTo(p.x, p.y); }
      g.stroke();
      for (const d of m.detections) { const p = T(d.x, d.y); g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, 5, 0, 7); g.fill(); }
      g.fillStyle = '#fff'; g.font = '800 16px ui-rounded, -apple-system';
      g.fillText(`${Units.s(m.ballSpeed)} ${Units.sl()}  ·  ${m.vla.toFixed(1)}°`, o.x + 14, o.y - 18);
    });
    setTimeout(() => { this.frozen = false; }, 2600);
  }

  updTally() { const T = this.tally; this.tallyEl.textContent = `${T.ok} leído${T.ok === 1 ? '' : 's'}${T.bad ? ` · ${T.bad} a repetir` : ''}`; }
  registerMeasurement(m, source) {
    if (this.gate) this.gate.reset();
    if (source === 'camera') { this.tally.ok++; this.updTally(); }
    if (this.club === 'PT') m.vla = Math.min(m.vla, 3);
    const shot = shotFromMeasurement({ ...m, hlaMeasured: Settings.data.estimateHLA }, this.club, { session: this.session, source });
    this.shots.push(shot);
    Shots.add(storableShot(shot));
    this.tileBox.innerHTML = '';
    const t = tiles(LM_TILES, shot);
    t.querySelectorAll('.tile').forEach((el) => el.classList.add('flash'));
    this.tileBox.append(t);
    countUp(t);
    sfxStrike(['DR', '3W', '5W', 'HY'].includes(this.club) ? 'wood' : this.club === 'PT' ? 'putter' : 'iron');
    const cname = clubById(this.club).name;
    if (this.club === 'PT') say(`Putt. ${Units.s(shot.ballSpeed, 1)} ${Units.speed === 'mph' ? 'millas' : 'kilómetros por hora'}. Rodaría ${Units.d(shot.total, 1)} ${Units.dist === 'yd' ? 'yardas' : 'metros'}.`);
    else say(`${cname}. Carry ${Math.round(+Units.d(shot.carry, 0))} ${Units.dist === 'yd' ? 'yardas' : 'metros'}. Velocidad ${Math.round(+Units.s(shot.ballSpeed, 0))}. Salida ${shot.vla.toFixed(0)} grados.`);
    if (m.confidence < 0.45) toast('Lectura con baja confianza (pocos fotogramas). Prueba con 0,5× o slow-mo.', 2600);
    return shot;
  }

  // ── Ajustes de cámara ──
  openSettings() {
    const D = Settings.data;
    const content = h('div', {},
      h('h3', {}, 'Ajustes de cámara'),
      h('div', { class: 'list' },
        row('Dirección de salida en la imagen', seg([['left', '← Izq.'], ['right', 'Der. →']], D.targetDir, (v) => { Settings.set('targetDir', v); if (this.tracker) this.tracker.detector.cfg.targetDir = v; })),
        row('Lente', select(Object.entries(LENSES).map(([k, l]) => [k, l.label]), D.lens, (v) => { Settings.set('lens', v); Settings.set('deviceId', null); }), 'Se aplica al reiniciar la cámara'),
        row('Fotogramas por segundo', seg([[30, '30'], [60, '60'], [120, '120']], D.fps, (v) => Settings.set('fps', +v)), 'Safari suele limitar a 60 fps en directo'),
        row('Resolución de análisis', seg([[640, 'Rápida'], [960, 'Media'], [1280, 'Alta']], D.workW, (v) => { Settings.set('workW', +v); if (this.tracker) this.tracker.workW = +v; })),
        row('Estimar dirección (experimental)', toggle(D.estimateHLA, (v) => { Settings.set('estimateHLA', v); if (this.tracker) this.tracker.detector.cfg.estimateHLA = v; }), 'Por el cambio de tamaño aparente de la bola'),
        row('Voz con resultados', toggle(D.voice, (v) => { Settings.set('voice', v); setVoice(v); })),
        row('Linterna', toggle(false, (v) => this.tracker?.setTorch(v).then((ok) => !ok && toast('Esta cámara no tiene linterna')))),
      ),
      h('div', { class: 'section' }, 'Cámara específica'),
      h('div', { class: 'list', id: 'camlist' }, row('Cargando…', h('span'))),
      h('div', { class: 'flex mt' }, h('button', { class: 'btn primary flex1', onclick: () => { close(); this.startCamera(); } }, 'Reiniciar cámara')),
    );
    const close = modal(content);
    LiveTracker.listCameras().then((cams) => {
      const box = content.querySelector('#camlist');
      box.innerHTML = '';
      if (!cams.length) box.append(row('Sin cámaras (concede permiso primero)', h('span')));
      cams.forEach((c, i) => box.append(row(c.label || `Cámara ${i + 1}`, h('button', { class: 'btn small' + (D.deviceId === c.deviceId ? ' primary' : ''), onclick: () => { Settings.set('deviceId', c.deviceId); close(); this.startCamera(); } }, D.deviceId === c.deviceId ? 'En uso' : 'Usar'))));
    });
  }

  // ── Sesión ──
  openSession() {
    const all = this.shots.length ? this.shots : Shots.all().slice(-60);
    const byClub = {};
    for (const s of all) (byClub[s.club] ||= []).push(s);
    const k = Units.dl(), sp = Units.sl();
    const avgRows = Object.entries(byClub).map(([c, a]) => h('tr', {},
      h('td', {}, h('span', { class: 'chip', style: `color:${clubColor(c)}` }, c), ' ', h('span', { class: 'muted' }, `×${a.length}`)),
      h('td', {}, Units.s(mean(a.map((s) => s.ballSpeed)))),
      h('td', {}, mean(a.map((s) => s.vla)).toFixed(1)),
      h('td', {}, Math.round(mean(a.map((s) => s.spin)))),
      h('td', {}, Units.d(mean(a.map((s) => s.carry)))),
      h('td', {}, '±' + Units.d(std(a.map((s) => s.carry)))),
      h('td', {}, Units.d(mean(a.map((s) => s.total)))),
    ));
    const shotRows = all.slice().reverse().map((s, i) => h('tr', {},
      h('td', {}, `${all.length - i}`, ' ', h('span', { style: `color:${clubColor(s.club)}` }, s.club)),
      h('td', {}, Units.s(s.ballSpeed)), h('td', {}, s.vla.toFixed(1)), h('td', {}, Math.round(s.spin)),
      h('td', {}, Units.d(s.carry)), h('td', {}, Units.d(s.total)), h('td', {}, Units.d(s.height)),
    ));
    const content = h('div', {},
      h('div', { class: 'flex' }, h('h3', { class: 'flex1' }, this.shots.length ? 'Sesión actual' : 'Últimos golpes'), h('button', { class: 'btn small', onclick: () => exportCSV(all) }, 'Exportar CSV')),
      all.length ? h('div', {},
        h('div', { class: 'section' }, 'Promedios por palo'),
        h('div', { class: 'list', style: 'overflow-x:auto' }, h('table', { class: 'dtable' },
          h('tr', {}, h('th', {}, 'Palo'), h('th', {}, `Bola ${sp}`), h('th', {}, 'Salida'), h('th', {}, 'Spin~'), h('th', {}, `Carry ${k}`), h('th', {}, 'Disp.'), h('th', {}, `Total ${k}`)),
          ...avgRows)),
        h('div', { class: 'section' }, 'Golpes'),
        h('div', { class: 'list', style: 'overflow-x:auto;max-height:40vh' }, h('table', { class: 'dtable' },
          h('tr', {}, h('th', {}, '#'), h('th', {}, sp), h('th', {}, 'VLA'), h('th', {}, 'Spin~'), h('th', {}, 'Carry'), h('th', {}, 'Total'), h('th', {}, 'Altura')),
          ...shotRows)),
      ) : h('div', { class: 'empty' }, 'Aún no hay golpes. Coloca la bola y golpea.'),
    );
    modal(content);
  }

  openFlight() {
    const all = this.shots.length ? this.shots : Shots.all().slice(-30);
    const c1 = h('canvas', { class: 'chart' }), c2 = h('canvas', { class: 'chart', style: 'height:260px' });
    modal(h('div', {}, h('h3', {}, 'Trayectorias'), c1, h('div', { class: 'mt' }), c2, h('p', { class: 'small muted' }, 'Último golpe en naranja. La elipse muestra la dispersión del carry (≈90%).')));
    requestAnimationFrame(() => { drawSide(c1, all); drawTop(c2, all); });
  }

  // ── Análisis de vídeo a cámara lenta ──
  openSlowmo() {
    const video = h('video', { playsinline: true, muted: true });
    const ov = h('canvas', { class: 'ov' });
    const stage = h('div', { class: 'stage' }, video, ov);
    const file = h('input', { type: 'file', accept: 'video/*', style: 'display:none' });
    const info = h('div', { class: 'small muted mt' }, 'Graba con la app Cámara en modo Cámara lenta (240 fps), con el móvil en el trípode igual que en directo. Después elige el vídeo aquí.');
    const scrub = h('input', { type: 'range', min: 0, max: 1000, value: 0, step: 1, style: 'width:100%' });
    const fileFps = h('input', { type: 'number', value: 30, min: 1, max: 480, style: 'width:70px' });
    const recFps = h('input', { type: 'number', value: 240, min: 1, max: 480, style: 'width:70px' });
    const status = h('div', { class: 'small mt' }, '');
    let analyzer = null, ballPt = null, mode = 'ball', manualPts = [];
    const step = (n) => { const f = +fileFps.value || 30; video.currentTime = clamp(video.currentTime + n / f, 0, video.duration || 0); };
    const drawOv = () => {
      const r = video.getBoundingClientRect();
      ov.width = r.width * 2; ov.height = r.height * 2;
      const g = ov.getContext('2d'); g.scale(2, 2);
      const sx = r.width / video.videoWidth;
      const k = video.videoWidth / (analyzer?.canvas.width || video.videoWidth);
      if (ballPt) { g.strokeStyle = '#3ddc84'; g.lineWidth = 2; g.beginPath(); g.arc(ballPt.x * k * sx, ballPt.y * k * sx, Math.max(8, (ballPt.r || 6) * k * sx + 4), 0, 7); g.stroke(); }
      for (const p of manualPts) { g.fillStyle = '#ff5a1f'; g.beginPath(); g.arc(p.x * k * sx, p.y * k * sx, 5, 0, 7); g.fill(); }
    };
    video.addEventListener('seeked', () => { scrub.value = (video.currentTime / (video.duration || 1)) * 1000; drawOv(); });
    scrub.oninput = () => { video.currentTime = (scrub.value / 1000) * (video.duration || 0); };
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      analyzer = new VideoFileAnalyzer(video, { workW: 1280 });
      status.textContent = 'Cargando vídeo…';
      const meta = await analyzer.load(f);
      status.textContent = `Vídeo ${meta.w}×${meta.h}, ${meta.duration.toFixed(2)} s. Midiendo cadencia…`;
      const fps = await analyzer.measureFps();
      if (fps) {
        fileFps.value = Math.round(fps);
        // si el archivo ya es de alta velocidad, grabación = archivo
        if (fps > 100) recFps.value = Math.round(fps);
      }
      status.textContent = `Cadencia del archivo ≈ ${fileFps.value} fps. Avanza hasta justo ANTES del impacto y toca la bola.`;
    };
    stage.addEventListener('pointerdown', (e) => {
      if (!analyzer) return;
      const r = video.getBoundingClientRect();
      const sx = video.videoWidth / r.width;
      const k = (analyzer.canvas.width || 1280) / video.videoWidth;
      const x = (e.clientX - r.left) * sx * k, y = (e.clientY - r.top) * sx * k;
      if (mode === 'ball') {
        const fr = analyzer.grab(0);
        ballPt = { x, y, t: video.currentTime };
        import('./tracker.js').then(({ ShotDetector }) => {
          const d = new ShotDetector();
          const b = d.findBall(fr, { x, y });
          if (b) { ballPt = { ...b, t: video.currentTime }; status.textContent = `Bola fijada (${(b.r * 2).toFixed(1)} px). Pulsa “Analizar”.`; }
          else status.textContent = 'No distingo la bola ahí; prueba a tocar justo encima o usa el modo manual.';
          drawOv();
        });
      } else {
        manualPts.push({ x, y, t: video.currentTime });
        status.textContent = manualPts.length === 1 ? 'Ahora avanza 2–6 fotogramas y toca de nuevo la bola en vuelo.' : 'Listo: calculando.';
        drawOv();
        if (manualPts.length === 2 && ballPt) {
          const ts = (+fileFps.value) / (+recFps.value);
          const res = VideoFileAnalyzer.manual({ ball: ballPt, p1: manualPts[0], p2: manualPts[1], t1: manualPts[0].t * ts, t2: manualPts[1].t * ts, targetDir: Settings.data.targetDir });
          if (res.ballSpeed > 0) { const s = this.registerMeasurement(res, 'slowmo'); status.textContent = `Resultado: ${Units.s(s.ballSpeed)} ${Units.sl()} · ${s.vla.toFixed(1)}° · carry ${Units.d(s.carry)} ${Units.dl()}`; }
          manualPts = [];
        }
      }
    });
    const content = h('div', { class: 'vfa' },
      h('h3', {}, 'Análisis slow-mo'),
      file,
      h('button', { class: 'btn primary block', onclick: () => file.click() }, icon('video'), 'Elegir vídeo'),
      info,
      h('div', { class: 'mt' }, stage),
      scrub,
      h('div', { class: 'flex mt' },
        h('button', { class: 'btn small', onclick: () => step(-10) }, '−10'), h('button', { class: 'btn small', onclick: () => step(-1) }, '◀'),
        h('button', { class: 'btn small', onclick: () => step(1) }, '▶'), h('button', { class: 'btn small', onclick: () => step(10) }, '+10'),
        h('div', { class: 'flex1' }),
        h('span', { class: 'small muted' }, 'Archivo'), fileFps, h('span', { class: 'small muted' }, 'Grabado'), recFps,
      ),
      h('div', { class: 'flex mt' },
        seg([['ball', 'Auto'], ['manual', 'Manual']], 'ball', (v) => { mode = v === 'manual' && ballPt ? 'manual' : 'ball'; manualPts = []; status.textContent = mode === 'manual' ? 'Avanza al primer fotograma con la bola en vuelo y tócala.' : 'Toca la bola antes del impacto.'; }),
        h('button', { class: 'btn primary flex1', onclick: async () => {
          if (!analyzer || !ballPt) { status.textContent = 'Primero elige un vídeo y toca la bola.'; return; }
          status.textContent = 'Analizando fotograma a fotograma…';
          const res = await analyzer.analyze({ tStart: ballPt.t, ball: ballPt, fileFps: +fileFps.value, recFps: +recFps.value, targetDir: Settings.data.targetDir, maxFrames: 160 });
          if (res && res.ok) {
            const s = this.registerMeasurement(res, 'slowmo');
            status.innerHTML = `<b>${Units.s(s.ballSpeed)} ${Units.sl()}</b> · salida <b>${s.vla.toFixed(1)}°</b> · carry <b>${Units.d(s.carry)} ${Units.dl()}</b> · ${res.detections.length} detecciones`;
          } else status.textContent = (res && res.reason) || 'No se pudo analizar. Prueba el modo manual.';
        } }, 'Analizar'),
      ),
      status,
    );
    modal(content);
  }
}

export function exportCSV(shots) {
  const head = ['fecha', 'palo', 'vel_bola_ms', 'vla', 'hla', 'spin_est', 'eje', 'vel_palo_est', 'carry_m', 'total_m', 'lateral_m', 'altura_m', 'caida_deg', 'vuelo_s', 'fuente'];
  const lines = [head.join(',')];
  for (const s of shots) lines.push([new Date(s.ts).toISOString(), s.club, s.ballSpeed.toFixed(2), s.vla.toFixed(1), (s.hla || 0).toFixed(1), Math.round(s.spin), (s.spinAxis || 0).toFixed(1), (s.clubSpeed || 0).toFixed(2), s.carry.toFixed(1), s.total.toFixed(1), (s.totalSide || 0).toFixed(1), s.height.toFixed(1), s.landAngle.toFixed(1), s.hangTime.toFixed(2), s.source || ''].join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const file = new File([blob], 'carry-golpes.csv', { type: 'text/csv' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: 'Golpes CARRY' }).catch(() => {});
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'carry-golpes.csv'; a.click(); }
}

// ═════════════════════════════════════════════════════════════
//  Fuente de golpes por cámara para el simulador / prácticas
// ═════════════════════════════════════════════════════════════
export class CameraSource {
  constructor(parent, onMeasure) {
    this.onMeasure = onMeasure;
    this.parent = parent;
    this.video = h('video', { playsinline: true, muted: true, autoplay: true });
    this.thumbOv = h('canvas', { style: 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none' });
    this.st = h('div', { class: 'st' }, 'Cámara…');
    this.el = h('div', { class: 'camthumb' }, this.video, this.thumbOv, this.st);
    this.el.onclick = () => this.openCalib();
    // Estado grande, legible a 2 m de distancia
    this.bigT = h('div', { class: 't' }, '');
    this.bigS = h('div', { class: 's' }, '');
    this.big = h('div', { class: 'camstatus' }, this.bigT, this.bigS);
    parent.append(this.el, this.big);
    this.prompt = { mode: 'shot', text: '' };
    this.lastState = null;
  }
  static lensFacing() { return Settings.data.simLens === 'front' ? 'user' : 'environment'; }
  async start() {
    try {
      this.tracker = await startRigTracker(this.video, {
        estimateHLA: Settings.data.dirMode === 'camera',
        onUpdate: (r) => this.onUpdate(r),
        onShot: (m) => {
          this.lastRead = m;
          if (this.pf) return;
          if (m && m.relocated) { this.tracker.detector.cooldownUntil = 0; return; } // la bola solo se ha movido de sitio
          if (this.prompt.mode === 'wait') {
            // golpe dado mientras la bola de la pantalla aún está en juego: ANTES se perdía en
            // silencio. Ahora se guarda y se juega en cuanto acabe la animación (que se acelera)
            if (m && m.ok) {
              this.queued = { m, at: performance.now() };
              beep();
              say('Golpe recibido.', { interrupt: false });
              if (this.onQueued) this.onQueued();
              return;
            }
            if (m && m.rejected && !m.fast && !m.loud) return;
          }
          if (m && m.ok) { this.onMeasure(m); return; }
          if (m && m.rejected && !m.fast && !m.loud) return; // nada rápido y algo junto a la bola: solo se movió, nada que decir
          // descartado: NO se juega ni cuenta golpe; se explica por qué
          toast(`${(m && m.reason) || 'Golpe no leído'} · no cuenta, repite`, 3400);
          say((m && m.voice) || 'No lo he leído. Repite el golpe.', { interrupt: true });
          if (this.gate) this.gate.reset();
        },
      });
      this.offArm = armVoice(this.tracker, () => (this.armInfo ? this.armInfo() : ''), () => this.prompt.mode !== 'wait' && !this.pf);
    } catch (e) {
      this.st.textContent = 'Sin cámara';
      this.setBig('SIN CÁMARA', LiveTracker.explain(e), '#ff4d4f');
      say('No puedo abrir la cámara.');
    }
  }
  setPrompt(mode, text) {
    if (mode !== 'wait' && this.prompt.mode === 'wait' && this.gate) this.gate.reset();
    this.prompt = { mode, text };
    // golpe que llegó durante la animación: jugarlo ya (no hace falta repetirlo)
    if (mode !== 'wait' && this.queued) {
      const q = this.queued; this.queued = null;
      if (this.tracker?.arm) this.tracker.arm.pendingVoice = null;
      if (performance.now() - q.at < 45000) { setTimeout(() => { if (this.prompt.mode !== 'wait') this.onMeasure(q.m); }, 650); return; }
    }
    // la bola ya estaba lista durante la animación: decirlo ahora, con el palo nuevo
    const A = this.tracker?.arm;
    if (mode !== 'wait' && A?.pendingVoice) { const f = A.pendingVoice; A.pendingVoice = null; if (A.armed) setTimeout(f, 400); }
    if (mode === 'wait') this.setBig('ESPERA', text || 'Bola en juego: no golpees todavía', '#9aa6a2');
    else this.render(this.lastState);
  }
  setBig(t, s, color) {
    this.big.classList.toggle('hidden', !t);
    this.bigT.textContent = t; this.bigS.textContent = s || '';
    this.big.style.setProperty('--c', color || '#fff');
  }
  render(state) {
    if (this.prompt.mode === 'wait') return;
    const p = this.prompt.text;
    if (state === 'tracking' || state === 'cooldown') { this.setBig('LEYENDO…', p, '#ff5a1f'); return; }
    // ayudante antes de cada tiro: posición de la bola respecto a su marca, trípode y luz
    if (!this.tracker) return;
    this.coach ||= new ShotCoach(this.tracker);
    this.gate ||= new VoiceGate();
    const ev = this.coach.evaluate();
    this.coachEv = ev;
    const col = { ok: '#3ddc84', fix: '#ffb020', none: '#ffb020', alert: '#ff4d4f' }[ev.level];
    this.setBig(ev.title, ev.level === 'ok' ? p : `${ev.detail}${p ? ' · ' + p : ''}`, col);
    if (ev.level === 'ok' && !this.okBeeped) { this.okBeeped = true; if (!this.tracker.arm || this.tracker.arm.mode === 'off') beep(); }
    if (ev.level !== 'ok') this.okBeeped = false;
    if (!this.pf) this.gate.push(ev.voice, ev.level === 'ok', ev.once);
  }
  onUpdate(r) {
    const t = { searching: '● Buscando bola', ready: '● Lista', tracking: '● Impacto', cooldown: '● Leyendo…' }[r.state] || r.state;
    this.st.textContent = t;
    this.st.style.color = r.state === 'ready' ? '#3ddc84' : r.state === 'searching' ? '#ffb020' : '#ff5a1f';
    if (r.state !== this.lastState) { this.lastState = r.state; this.render(r.state); }
    else if (performance.now() - (this._coachT || 0) > 300) { this._coachT = performance.now(); this.render(r.state); }
    this.drawThumb();
    if (this.calibDraw) this.calibDraw();
  }
  drawThumb() {
    const c = this.thumbOv, d = this.tracker && this.tracker.detector;
    const r = this.el.getBoundingClientRect();
    if (!d || !r.width) return;
    if (c.width !== Math.round(r.width * 2)) { c.width = Math.round(r.width * 2); c.height = Math.round(r.height * 2); }
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    const b = d.ball || d.cand;
    const rigZ = Rig.get()?.ballZone, hz = Rig.get()?.hitZone;
    const vw0 = this.tracker.canvas.width, vh0 = this.tracker.canvas.height;
    const sc0 = Math.max(c.width / vw0, c.height / vh0);
    const ox0 = (c.width - vw0 * sc0) / 2, oy0 = (c.height - vh0 * sc0) / 2;
    drawArmZone(g, this.tracker, (x, y) => ({ x: this.tracker.facing === 'user' ? c.width - (ox0 + x * sc0) : ox0 + x * sc0, y: oy0 + y * sc0 }), { fs: 18, lw: 3 });
    if (hz) {
      let ax = ox0 + hz.x0 * vw0 * sc0, bx = ox0 + hz.x1 * vw0 * sc0;
      if (this.tracker.facing === 'user') { const t = c.width - bx; bx = c.width - ax; ax = t; }
      g.strokeStyle = 'rgba(61,220,132,0.9)'; g.lineWidth = 3; g.fillStyle = 'rgba(61,220,132,0.10)';
      g.fillRect(ax, oy0 + hz.y0 * vh0 * sc0, bx - ax, (hz.y1 - hz.y0) * vh0 * sc0);
      g.strokeRect(ax, oy0 + hz.y0 * vh0 * sc0, bx - ax, (hz.y1 - hz.y0) * vh0 * sc0);
    }
    if (rigZ) {
      let zx = ox0 + rigZ.x * vw0 * sc0; if (this.tracker.facing === 'user') zx = c.width - zx;
      g.strokeStyle = '#4aa3ff'; g.lineWidth = 3; g.setLineDash([6, 5]);
      g.beginPath(); g.arc(zx, oy0 + rigZ.y * vh0 * sc0, rigZ.r * vw0 * sc0 + 14, 0, 7); g.stroke(); g.setLineDash([]);
    }
    if (!b) return;
    // object-fit: cover
    const vw = this.tracker.canvas.width, vh = this.tracker.canvas.height;
    const sc = Math.max(c.width / vw, c.height / vh);
    const ox = (c.width - vw * sc) / 2, oy = (c.height - vh * sc) / 2;
    let x = ox + b.x * sc;
    if (this.tracker.facing === 'user') x = c.width - x;
    g.strokeStyle = d.state === 'ready' ? '#3ddc84' : '#ffb020'; g.lineWidth = 4;
    g.beginPath(); g.arc(x, oy + b.y * sc, b.r * sc + 8, 0, 7); g.stroke();
  }
  openCalib(first) {
    if (!this.tracker) return;
    if (this.pf) return;
    this.pf = new Preflight({
      tracker: this.tracker, video: this.video, title: first ? 'Preparación antes de jugar' : 'Preparación',
      onDone: () => { this.pf = null; this.coach = null; this.render(this.lastState); },
      onChangeCamera: () => { this.pf.close(); chooseCameraWizard((r) => { if (r) { this.tracker.dispose(); this.start().then(() => this.openCalib(true)); } }); },
    });
  }
  // Muestra lo que vio la cámara en el último golpe (fotograma + detecciones)
  showLastRead() {
    const m = this.lastRead;
    if (!m) { toast('Aún no hay ninguna lectura de cámara'); return; }
    const cv = h('canvas', { style: 'width:100%;border-radius:12px;background:#000;display:block' });
    const frames = (m.frames || []).filter((f) => f.rgba);
    let fi = Math.max(0, frames.length - 1);
    const info = h('div', { class: 'small mt' });
    const draw = () => {
      const f = frames[fi] || (m.refFrame && m.refFrame.rgba ? m.refFrame : null);
      if (!f) { info.textContent = 'No se guardó imagen de este golpe.'; return; }
      cv.width = f.w; cv.height = f.h;
      const g = cv.getContext('2d');
      g.putImageData(f.rgba, 0, 0);
      if (m.ball) { g.strokeStyle = '#3ddc84'; g.lineWidth = 3; g.beginPath(); g.arc(m.ball.x, m.ball.y, m.ball.r + 4, 0, 7); g.stroke(); }
      if (m.detections) {
        g.strokeStyle = '#ff5a1f'; g.lineWidth = 3; g.beginPath(); g.moveTo(m.ball.x, m.ball.y);
        for (const d of m.detections) g.lineTo(d.x, d.y);
        g.stroke();
        m.detections.forEach((d, i) => { g.fillStyle = i === m.detections.length - 1 ? '#fff' : '#ffb020'; g.beginPath(); g.arc(d.x, d.y, 5, 0, 7); g.fill(); });
      }
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, f.w, 34);
      g.fillStyle = '#fff'; g.font = '700 18px -apple-system';
      g.fillText(`Fotograma ${fi + 1}/${frames.length}  ·  ${m.fps ? Math.round(m.fps) + ' fps' : ''}`, 10, 23);
      info.innerHTML = m.ok
        ? `<b>${Units.s(m.ballSpeed)} ${Units.sl()}</b> · salida <b>${m.vla.toFixed(1)}°</b> · ${m.detections.length} detecciones · confianza ${Math.round((m.confidence || 0) * 100)}% · bola ${(m.ball.r * 2).toFixed(1)} px (${m.mmPerPx.toFixed(2)} mm/px)`
        : `<b style="color:#ff4d4f">No leído:</b> ${m.reason || ''}. Consejo: más luz, fondo oscuro detrás de la bola y la bola en el primer tercio de la imagen.`;
    };
    modal(h('div', {}, h('h3', {}, 'Última lectura de la cámara'), cv,
      h('div', { class: 'flex mt' }, h('button', { class: 'btn small', onclick: () => { fi = Math.max(0, fi - 1); draw(); } }, '◀'), h('button', { class: 'btn small', onclick: () => { fi = Math.min(frames.length - 1, fi + 1); draw(); } }, '▶'), h('span', { class: 'small muted' }, 'Verde: bola en reposo · naranja: trayectoria detectada')),
      info));
    draw();
  }
  stop() { if (this.pf) this.pf.close(); if (this.tracker) this.tracker.dispose(); this.el.remove(); this.big.remove(); }
}

// Pitido corto cuando la bola está lista
let beepAC = null;
function beep() { try { sfxBeep(); } catch {} }

export { sideFmt };
void $; void fmtDate;
