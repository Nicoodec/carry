// ─────────────────────────────────────────────────────────────
//  CARRY · Preparación guiada antes de jugar
//  Comprueba todo lo que necesita la lectura por cámara y lo dice
//  en voz alta, para hacerlo desde el sitio de golpeo sin tocar el móvil.
// ─────────────────────────────────────────────────────────────
import { h, clamp, Units } from './util.js';
import { Settings } from './state.js';
import { Rig, autoSelect, KIND_LABEL, KIND_FOV, classify } from './rig.js';
import { say, unlockAudio } from './audio.js';
import { seg } from './ui.js';
import { sceneThumb, thumbToB64 } from './coach.js';

const BALL_R_MM = 21.335;
const ICON = { ok: '✓', warn: '!', bad: '✕', wait: '…' };

export class Preflight {
  // tracker: LiveTracker ya arrancado · onDone(ok) al terminar
  constructor({ tracker, video, onDone, onChangeCamera, title }) {
    this.tracker = tracker; this.video = video; this.onDone = onDone; this.onChangeCamera = onChangeCamera;
    this.title = title || 'Preparación';
    this.lastSpoken = ''; this.lastSpeakT = 0; this.allOkSince = 0;
    this.level = null;
    this.build();
    this.timer = setInterval(() => this.tick(), 250);
    this.rafDraw();
    this.startMotion();
    unlockAudio();
    setTimeout(() => say('Preparación. Coloca la bola en la zona marcada.'), 400);
  }

  build() {
    this.cv = h('canvas', { class: 'pf-cam' });
    this.list = h('div', { class: 'pf-list' });
    this.countdown = h('div', { class: 'pf-count hidden' });
    const mirror = this.tracker?.facing === 'user';
    this.mirror = mirror;
    this.autoBtn = h('button', { class: 'btn small', onclick: () => { this.auto = !this.auto; Settings.set('pfAuto', this.auto); this.autoBtn.classList.toggle('primary', this.auto); } }, 'Empezar solo al estar todo bien');
    this.auto = Settings.data.pfAuto ?? true;
    this.autoBtn.classList.toggle('primary', this.auto);
    const rig = Rig.get();
    this.el = h('div', { class: 'preflight' },
      h('div', { class: 'pf-head' },
        h('div', {}, h('h2', {}, this.title), h('div', { class: 'small muted' }, (rig?.label || this.tracker?.camLabel || 'Cámara') + (rig?.fps ? ` · ${rig.fps} fps medidos` : ''))),
        h('div', { class: 'flex' },
          this.onChangeCamera ? h('button', { class: 'btn small', onclick: () => this.onChangeCamera() }, 'Elegir cámara') : null,
          h('button', { class: 'btn small', onclick: () => { this.tracker.detector.reset(); say('Buscando la bola'); } }, 'Buscar bola'),
        )),
      h('div', { class: 'pf-body' },
        h('div', { class: 'pf-view' }, this.cv, this.countdown),
        h('div', { class: 'pf-side' },
          this.list,
          h('div', { class: 'list mt' },
            h('div', { class: 'row' }, h('div', { class: 'lbl' }, 'Mano'), seg([['right', 'Diestro'], ['left', 'Zurdo']], Settings.data.targetDir, (v) => { Settings.set('targetDir', v); this.tracker.detector.cfg.targetDir = v; })),
          ),
          h('div', { class: 'flex mt', style: 'flex-wrap:wrap' },
            this.autoBtn,
            h('button', { class: 'btn primary flex1', onclick: () => this.finish(true) }, 'Empezar'),
          ),
        ),
      ),
    );
    // tocar la imagen fija la bola
    this.cv.addEventListener('pointerdown', (e) => {
      const r = this.cv.getBoundingClientRect();
      const k = this.tracker.canvas.width / r.width;
      let x = (e.clientX - r.left) * k;
      if (this.mirror) x = this.tracker.canvas.width - x;
      this.tracker.detector.setSearchHint(x, (e.clientY - r.top) * k);
    });
    document.body.append(this.el);
  }

  startMotion() {
    const onMotion = (e) => {
      const gr = e.accelerationIncludingGravity; if (!gr || gr.x == null) return;
      const ang = Math.atan2(gr.x, gr.y) * 57.3;
      const gl = Math.hypot(gr.x, gr.y, gr.z) || 9.8;
      this.level = { roll: ang - Math.round(ang / 90) * 90, pitch: Math.asin(clamp(gr.z / gl, -1, 1)) * 57.3 };
    };
    this._motion = onMotion;
    const go = () => window.addEventListener('devicemotion', onMotion);
    if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
      DeviceMotionEvent.requestPermission().then((p) => p === 'granted' && go()).catch(() => { this.needMotionTap = true; });
    } else go();
  }

  // ── Comprobaciones ──
  evaluate() {
    const T = this.tracker, d = T.detector;
    const st = T.stats || { meanLuma: 0, motion: 0 };
    const w = T.canvas.width || 960, hgt = T.canvas.height || 540;
    const rig = Rig.get() || {};
    const kind = rig.kind || classify(T.camLabel || '');
    const fov = KIND_FOV[kind] || 80;
    const items = [];
    const add = (id, status, title, detail, voice) => items.push({ id, status, title, detail, voice });
    // 1. cámara y fps
    const fps = T.fpsMeas || 0;
    if (!T.running) add('cam', 'bad', 'Cámara', 'La cámara no está funcionando', 'No tengo acceso a la cámara.');
    else if (fps < 2) add('cam', 'wait', 'Cámara', 'Midiendo fotogramas…');
    else {
      const k = KIND_LABEL[kind] || 'Cámara';
      if (fps >= 50) add('cam', kind === 'ultra' || kind === 'wide' ? 'ok' : 'warn', `${k} · ${Math.round(fps)} fps`, kind === 'front' ? 'Bien. La trasera 0,5× es más precisa' : 'Perfecta para leer la bola');
      else if (fps >= 28) add('cam', 'warn', `${k} · ${Math.round(fps)} fps`, 'Pocos fotogramas: lecturas menos precisas. Prueba otra cámara', `La cámara va a ${Math.round(fps)} fotogramas por segundo.`);
      else add('cam', 'bad', `${k} · ${Math.round(fps)} fps`, 'Demasiado lenta para leer la bola', 'La cámara va demasiado lenta.');
    }
    // 2. luz
    const L = st.meanLuma;
    if (L >= 60) add('light', 'ok', 'Luz', `Buena (${Math.round(L)})`);
    else if (L >= 35) add('light', 'warn', 'Luz', 'Algo escasa: más luz = imagen más nítida', 'Hay poca luz.');
    else add('light', 'bad', 'Luz', 'Falta luz para ver la bola', 'Falta luz. Necesito más luz para ver la bola.');
    // 3. nivel
    if (!this.level) add('level', 'warn', 'Nivel', this.needMotionTap ? 'Toca la imagen para activar el nivel' : 'Sin datos del sensor de movimiento');
    else {
      const { roll, pitch } = this.level;
      if (Math.abs(roll) < 2 && Math.abs(pitch) < 6) add('level', 'ok', 'Nivel', `Recto (${roll.toFixed(1)}° · ${pitch.toFixed(1)}°)`);
      else if (Math.abs(roll) >= 2) add('level', 'bad', 'Nivel', `Torcido ${roll.toFixed(1)}°: endereza el móvil en el trípode`, `El móvil está torcido ${Math.abs(roll).toFixed(0)} grados. Endereza el trípode.`);
      else add('level', 'warn', 'Nivel', `Inclinado ${pitch.toFixed(1)}° hacia ${pitch > 0 ? 'arriba' : 'abajo'}`, `El móvil está inclinado hacia ${pitch > 0 ? 'arriba' : 'abajo'}. Ponlo vertical.`);
    }
    // 4. bola
    const b = d.ball || d.cand;
    if (!b) {
      add('ball', 'bad', 'Bola', 'No veo la bola. Colócala en la zona marcada o tócala en la imagen', 'No veo la bola. Colócala en la zona marcada.');
    } else {
      add('ball', d.state === 'ready' ? 'ok' : 'wait', 'Bola', d.state === 'ready' ? 'Detectada y fija' : 'Detectada, fijándola…');
      // 5. distancia (por el tamaño aparente)
      const fpx = (w / 2) / Math.tan((fov * Math.PI) / 360);
      const Z = (fpx * BALL_R_MM) / b.r / 1000;
      const dia = b.r * 2;
      if (dia < 6) add('dist', 'bad', 'Distancia', `Bola muy pequeña (${dia.toFixed(1)} px). Acerca el trípode`, 'La bola se ve muy pequeña. Acerca el trípode.');
      else if (Z > 3.0) add('dist', 'warn', 'Distancia', `${Z.toFixed(1)} m: algo lejos (ideal 1,5–2,5 m)`, 'El trípode está un poco lejos. Acércalo medio metro.');
      else if (Z < 1.1) add('dist', 'warn', 'Distancia', `${Z.toFixed(1)} m: muy cerca, la bola sale enseguida de la imagen`, 'El trípode está muy cerca. Aléjalo un poco.');
      else add('dist', 'ok', 'Distancia', `${Z.toFixed(1)} m de la bola · ${dia.toFixed(0)} px`);
      // 6. posición en la imagen
      const fx = b.x / w, fy = b.y / hgt;
      const toTarget = Settings.data.targetDir === 'right' ? fx : 1 - fx; // 0 = lejos del objetivo
      if (toTarget > 0.55) add('pos', 'bad', 'Posición', 'La bola está demasiado hacia el objetivo: casi no habrá vuelo en la imagen', 'Coloca la bola más atrás, más lejos del objetivo.');
      else if (toTarget > 0.42) add('pos', 'warn', 'Posición', 'Mejor un poco más atrás (primer tercio de la imagen)', 'Retrasa la bola un poco, alejándola del objetivo.');
      else if (toTarget < 0.08) add('pos', 'warn', 'Posición', 'Muy pegada al borde de la imagen', 'Adelanta la bola un poco hacia el objetivo.');
      else if (fy < 0.3) add('pos', 'warn', 'Posición', 'La bola está muy arriba en la imagen: baja o inclina el móvil', 'La bola está muy arriba. Baja un poco el móvil.');
      else if (fy > 0.93) add('pos', 'warn', 'Posición', 'La bola está en el borde inferior: sube un poco el móvil', 'La bola está muy abajo. Sube un poco el móvil.');
      else add('pos', 'ok', 'Posición', 'En la zona ideal: el vuelo cruzará la imagen');
      // 7. contraste
      const c = b.contrast || 0;
      if (c >= 45) add('contrast', 'ok', 'Contraste', 'La bola destaca bien del fondo');
      else if (c >= 25) add('contrast', 'warn', 'Contraste', 'Poco contraste: un fondo más oscuro ayuda', 'Hay poco contraste. Pon algo oscuro detrás de la bola.');
      else add('contrast', 'bad', 'Contraste', 'La bola no destaca del fondo', 'La bola no destaca del fondo.');
    }
    // 8. estabilidad
    if (st.motion > 9) add('still', 'warn', 'Estabilidad', 'Algo se mueve mucho en la imagen (¿trípode suelto?)', 'Algo se mueve en la imagen. Revisa el trípode.');
    else add('still', 'ok', 'Estabilidad', 'Imagen estable');
    // 9. sonido
    add('sound', 'ok', 'Voz y sonido', 'Sube el volumen. El interruptor de silencio apaga los efectos (la voz no)');
    return items;
  }

  tick() {
    if (!this.tracker) return;
    const items = this.evaluate();
    this.items = items;
    this.list.innerHTML = '';
    for (const it of items) {
      this.list.append(h('div', { class: 'pf-item ' + it.status }, h('div', { class: 'ic' }, ICON[it.status]), h('div', { class: 'tx' }, h('b', {}, it.title), h('small', {}, it.detail || ''))));
    }
    const blocking = items.filter((i) => i.status === 'bad' || i.status === 'wait');
    const warns = items.filter((i) => i.status === 'warn' && i.voice);
    const now = performance.now();
    const first = blocking.find((i) => i.voice) || warns[0];
    const allOk = !blocking.length;
    if (first && (first.voice !== this.lastSpoken ? now - this.lastSpeakT > 3500 : now - this.lastSpeakT > 9000)) {
      say(first.voice); this.lastSpoken = first.voice; this.lastSpeakT = now;
    }
    if (allOk) {
      if (!this.allOkSince) {
        this.allOkSince = now;
        say(warns.length ? 'Todo preparado, con algún aviso. Puedes golpear.' : 'Todo perfecto. Bola bien colocada. Puedes golpear.');
        this.lastSpeakT = now; this.lastSpoken = 'ok';
      }
      if (this.auto) {
        const left = Math.ceil(4 - (now - this.allOkSince) / 1000);
        this.countdown.classList.remove('hidden');
        this.countdown.textContent = left > 0 ? `Empezamos en ${left}…` : '';
        if (left <= 0) this.finish(true);
      }
    } else {
      this.allOkSince = 0;
      this.countdown.classList.add('hidden');
    }
  }

  rafDraw() {
    if (!this.el.isConnected) return;
    requestAnimationFrame(() => this.rafDraw());
    const T = this.tracker; if (!T || !this.video.videoWidth) return;
    const r = this.cv.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 2);
    if (this.cv.width !== Math.round(r.width * dpr)) { this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr); }
    const g = this.cv.getContext('2d');
    const W = this.cv.width, H = this.cv.height;
    g.save();
    if (this.mirror) { g.translate(W, 0); g.scale(-1, 1); }
    g.drawImage(this.video, 0, 0, W, H);
    const k = W / T.canvas.width;
    // zona ideal de la bola (primer tercio, mitad inferior)
    const right = Settings.data.targetDir === 'right';
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.setLineDash([10, 8]); g.lineWidth = 2;
    const zx0 = right ? W * 0.12 : W * 0.58, zx1 = right ? W * 0.42 : W * 0.88;
    g.strokeRect(zx0, H * 0.45, zx1 - zx0, H * 0.45);
    g.setLineDash([]);
    // zona guardada del montaje
    const rig = Rig.get();
    if (rig?.ballZone) { g.strokeStyle = 'rgba(74,163,255,0.8)'; g.lineWidth = 2; g.beginPath(); g.arc(rig.ballZone.x * W, rig.ballZone.y * H, Math.max(14, rig.ballZone.r * W * 3), 0, 7); g.stroke(); }
    // bola
    const d = T.detector; const b = d.ball || d.cand;
    if (b) {
      g.strokeStyle = d.state === 'ready' ? '#3ddc84' : '#ffb020'; g.lineWidth = 4;
      g.beginPath(); g.arc(b.x * k, b.y * k, b.r * k + 9, 0, 7); g.stroke();
      const dir = right ? 1 : -1;
      g.strokeStyle = 'rgba(61,220,132,0.55)'; g.lineWidth = 3; g.setLineDash([12, 10]);
      g.beginPath(); g.moveTo(b.x * k, b.y * k); g.lineTo(b.x * k + dir * W * 0.4, b.y * k - H * 0.18); g.stroke(); g.setLineDash([]);
    }
    g.restore();
    // horizonte del nivel
    if (this.level) {
      const a = (this.level.roll * Math.PI) / 180;
      g.strokeStyle = Math.abs(this.level.roll) < 2 ? 'rgba(61,220,132,0.8)' : 'rgba(255,77,79,0.85)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(W / 2 - Math.cos(a) * W * 0.18, H / 2 - Math.sin(a) * W * 0.18); g.lineTo(W / 2 + Math.cos(a) * W * 0.18, H / 2 + Math.sin(a) * W * 0.18); g.stroke();
    }
  }

  finish(ok) {
    if (this.done) return;
    this.done = true;
    clearInterval(this.timer);
    window.removeEventListener('devicemotion', this._motion);
    // guardar la zona de la bola: el trípode siempre está en el mismo sitio
    const T = this.tracker, b = T.detector.ball || T.detector.cand;
    if (b && T.canvas.width) Rig.save({ ballZone: { x: b.x / T.canvas.width, y: b.y / T.canvas.height, r: b.r / T.canvas.width }, targetDir: Settings.data.targetDir, bgRef: thumbToB64(sceneThumb(T.canvas)) });
    const bad = (this.items || []).filter((i) => i.status === 'bad').length;
    if (ok) say(bad ? 'Empezamos, aunque hay algo que revisar.' : '¡A jugar!');
    this.el.remove();
    this.onDone && this.onDone(ok);
  }
  close() { this.finish(false); }
}

// ── Asistente de elección de cámara ──
export async function chooseCameraWizard(onChosen) {
  const prog = h('div', { class: 'small muted mt' }, 'Probando cámaras…');
  const out = h('div', { class: 'list mt' });
  let priority = Settings.data.camPriority || 'precision';
  const box = h('div', { class: 'preflight pf-wizard' }, h('div', { class: 'inner' },
    h('h2', {}, 'Elegir la mejor cámara'),
    h('p', { class: 'muted small' }, 'Voy a abrir cada cámara del iPhone y medir cuántos fotogramas por segundo da de verdad y su campo de visión. Deja el móvil en el trípode.'),
    h('div', { class: 'list' }, h('div', { class: 'row' }, h('div', { class: 'lbl' }, 'Prioridad', h('small', {}, 'Precisión: trasera 0,5× (la voz te canta los datos) · Ver la pantalla: delantera')),
      seg([['precision', 'Máxima precisión'], ['screen', 'Ver la pantalla']], priority, (v) => { priority = v; Settings.set('camPriority', v); run(); }))),
    prog, out,
    h('div', { class: 'flex mt' }, h('button', { class: 'btn flex1', onclick: () => { box.remove(); onChosen && onChosen(null); } }, 'Cancelar')),
  ));
  document.body.append(box);
  let runId = 0;
  const run = async () => {
    const my = ++runId;
    out.innerHTML = '';
    prog.textContent = 'Probando cámaras…';
    say('Probando las cámaras');
    let res;
    try { res = await autoSelect(priority, (i, n, label) => { if (my === runId) prog.textContent = `Probando ${i + 1}/${n}: ${label}`; }); }
    catch (e) { prog.textContent = 'No hay permiso de cámara. Actívalo en Ajustes › Apps › Safari › Cámara.'; say('No tengo permiso para usar la cámara'); return; }
    if (my !== runId) return;
    if (!res.length) { prog.textContent = 'No se encontró ninguna cámara.'; return; }
    prog.textContent = 'Resultado (la mejor, arriba):';
    res.forEach((r, i) => out.append(h('div', { class: 'row' },
      h('div', { class: 'lbl' }, h('b', {}, (i === 0 ? '★ ' : '') + (KIND_LABEL[r.kind] || r.label)), h('small', {}, `${r.fps} fps · ${r.width}×${r.height} · luz ${r.luma}`)),
      h('button', { class: 'btn small' + (i === 0 ? ' primary' : ''), onclick: () => choose(r) }, i === 0 ? 'Usar (recomendada)' : 'Usar'))));
    say(`La mejor es la ${KIND_LABEL[res[0].kind] || 'cámara'}, a ${res[0].fps} fotogramas por segundo.`);
  };
  const choose = (r) => {
    Rig.save({ deviceId: r.deviceId, label: KIND_LABEL[r.kind] || r.label, kind: r.kind, fps: r.fps, width: r.width, height: r.height, facing: r.kind === 'front' ? 'user' : 'environment' });
    Settings.set('simLens', r.kind === 'front' ? 'front' : 'ultra');
    box.remove();
    onChosen && onChosen(r);
  };
  run();
}
void Units;
