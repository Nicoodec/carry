// ─────────────────────────────────────────────────────────────
//  CARRY · Diagnóstico de cámara (para encontrar y arreglar fallos)
// ─────────────────────────────────────────────────────────────
import { h } from './util.js';
import { icon, toast } from './ui.js';
import { Rig, KIND_LABEL } from './rig.js';
import { LiveTracker, LEARN } from './tracker.js';
import { startRigTracker } from './lm.js';
import { chooseCameraWizard } from './preflight.js';
import { Settings } from './state.js';
import { Recorder } from './recorder.js';
import { drawArmZone } from './arm.js';
import { voiceInfo } from './audio.js';

export function renderDiag(el, nav) {
  el.innerHTML = '';
  const video = h('video', { playsinline: true, muted: true, autoplay: true, class: 'pf-video' });
  const ov = h('canvas', { class: 'pf-cam pf-overlay' });
  const info = h('pre', { class: 'diag-pre' }, 'Abriendo cámara…');
  let tracker = null, timer = null, closed = false, lastRead = null;
  const recBtn = h('button', { class: 'btn primary', onclick: async () => {
    recBtn.disabled = true; recBtn.textContent = 'Preparando…';
    const r = await Recorder.share();
    if (r === 'empty') toast('Aún no hay golpes grabados');
    updRec();
  } }, 'Enviar golpes grabados');
  const updRec = async () => { const n = await Recorder.count(); recBtn.disabled = !n; recBtn.textContent = `Enviar golpes grabados (${n})`; };
  updRec();
  const ctl = { unmount() { closed = true; clearInterval(timer); if (tracker) tracker.dispose(); el.innerHTML = ''; } };
  el.append(h('div', { class: 'scroll' },
    h('div', { class: 'topbar' }, h('button', { class: 'btn icon', onclick: () => nav('settings') }, icon('back')), h('h2', {}, 'Diagnóstico de cámara')),
    h('p', { class: 'small muted' }, 'Pon la bola delante y deja la cámara unos segundos. Si algo falla, pulsa “Copiar informe” y pégamelo.'),
    h('div', { class: 'pf-view', style: 'max-width:720px' }, video, ov),
    h('div', { class: 'flex mt', style: 'flex-wrap:wrap' },
      h('button', { class: 'btn primary', onclick: () => copy() }, 'Copiar informe'),
      h('button', { class: 'btn', onclick: () => { if (tracker) tracker.detector.reset(); } }, 'Buscar bola'),
      h('button', { class: 'btn', onclick: () => { ctl.unmount(); chooseCameraWizard(() => nav('diag')); } }, 'Elegir cámara'),
      h('button', { class: 'btn', onclick: () => tracker && tracker.recover() }, 'Reiniciar cámara'),
    ),
    h('div', { class: 'section' }, 'Golpes grabados'),
    h('p', { class: 'small muted' }, 'La app guarda los fotogramas de tus últimos 60 golpes (leídos o descartados). Envíalos (AirDrop, correo, WhatsApp o Archivos) y pásame el archivo .carryrec: así afino la lectura con tus golpes reales.'),
    h('div', { class: 'flex', style: 'flex-wrap:wrap' },
      recBtn,
      h('button', { class: 'btn', onclick: async () => { await Recorder.clear(); updRec(); toast('Grabaciones borradas'); } }, 'Borrar grabaciones'),
    ),
    info,
  ));
  const report = () => {
    const T = tracker, d = T?.detector, rig = Rig.get() || {};
    const s = T?.settings || {};
    const b = d && (d.ball || d.cand);
    const lines = [
      `CARRY diagnóstico · ${new Date().toISOString()}`,
      `Dispositivo: ${navigator.userAgent.replace(/\(KHTML.*$/, '')}`,
      `Voz: ${JSON.stringify(voiceInfo())}`,
      `Pantalla: ${screen.width}x${screen.height} @${devicePixelRatio} · app instalada: ${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'sí' : 'no'}`,
      `Montaje: ${KIND_LABEL[rig.kind] || '-'} (${rig.label || '-'}) · fps guardados ${rig.fps || '-'} · ${rig.width || '?'}x${rig.height || '?'} · marca ${rig.ballZone ? 'sí' : 'no'} · referencia ${rig.bgRef ? 'sí' : 'no'}`,
      `Cámara: ${T?.camLabelRaw || '-'} · config ${T?.config || '-'} · ajustes ${s.width || '?'}x${s.height || '?'} @${s.frameRate ? Math.round(s.frameRate) : '?'} · estado ${T?.track?.readyState || '-'}`,
      `Capacidades: ${T?.caps ? Object.keys(T.caps).join(', ') : '-'}`,
      `Modo: ${T?.config || '-'} · FPS medidos: ${T?.fpsMeas ? T.fpsMeas.toFixed(1) : '-'} · fotogramas ${T?.frameCount || 0} · pantalla encendida: ${T?.awake ? 'sí' : 'no'} · imagen negra: ${T?.black ? 'SÍ' : 'no'} · pista ${T?.track?.muted ? 'silenciada' : 'activa'}`,
      `Imagen: luz media ${T?.stats ? T.stats.meanLuma.toFixed(0) : '-'} · movimiento ${T?.stats ? T.stats.motion.toFixed(1) : '-'} · ruido ${d?.lastNoise ? d.lastNoise.toFixed(1) : '-'} · resolución de trabajo ${T?.canvas.width}x${T?.canvas.height}`,
      `Detector: ${d?.state || '-'} · estable ${d?.stableCount ?? '-'} · radio esperado ${d?.cfg.expR ? d.cfg.expR.toFixed(1) : '-'} · mano ${Settings.data.targetDir} · zona de golpeo ${d?.cfg.hitZoneN ? 'sí' : 'NO'}`,
      `Bola: ${b ? `x ${b.x.toFixed(0)} y ${b.y.toFixed(0)} r ${b.r.toFixed(2)} px · contraste ${b.contrast?.toFixed(0)} · fondo ${b.bg ?? '-'} · pico ${b.peak ?? '-'} · muestras ${b.samples || '-'}` : 'no detectada'}`,
      `Exposición aprendida: ${LEARN.exposure ? '1/' + Math.round(1 / LEARN.exposure) + ' s' : '-'} (${LEARN.n || 0} golpes)`,
      `Armado: modo ${T?.arm?.mode || '-'} · ${T?.arm?.armed ? 'ARMADO' : 'sin armar'} · mano ${T?.arm?.handUp ? 'ARRIBA' : 'abajo'} · cambio en el recuadro ${T?.arm ? Math.round(T.arm.frac * 100) + ' %' : '-'}`,
      `Última lectura: ${lastRead ? (lastRead.ok ? `${lastRead.ballSpeed.toFixed(1)} m/s · ${lastRead.vla.toFixed(1)}° · ${lastRead.detections.length} detecciones · conf ${lastRead.confidence.toFixed(2)}` : `DESCARTADA (${lastRead.code || '-'}): ` + (lastRead.reason || (lastRead.relocated ? 'recolocada' : '?'))) : '-'}`,
      `Error: ${T?.lastError || '-'}`,
      'Registro:',
      ...(LiveTracker.LOG || []).slice(-25),
    ];
    return lines.join('\n');
  };
  const copy = async () => {
    const t = report();
    try { await navigator.clipboard.writeText(t); toast('Informe copiado'); }
    catch { const ta = h('textarea', { style: 'width:100%;height:200px' }); ta.value = t; info.after(ta); ta.select(); toast('Selecciona y copia el texto'); }
  };
  const draw = () => {
    if (!tracker || !video.videoWidth) return;
    const r = ov.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 2);
    ov.width = Math.round(r.width * dpr); ov.height = Math.round(r.height * dpr);
    const g = ov.getContext('2d');
    const vw = video.videoWidth, vh = video.videoHeight;
    const s = Math.min(r.width / vw, r.height / vh);
    const ox = (r.width - vw * s) / 2 * dpr, oy = (r.height - vh * s) / 2 * dpr;
    const k = (vw * s * dpr) / tracker.canvas.width;
    const mirror = tracker.facing === 'user';
    const X = (x) => (mirror ? ox + vw * s * dpr - x * k : ox + x * k);
    const d = tracker.detector;
    const last = tracker.ring?.[tracker.ring.length - 1];
    drawArmZone(g, tracker, (x, y) => ({ x: X(x), y: oy + y * k }), { fs: 13 * dpr, lw: 2 * dpr });
    const hz = d.cfg.hitZoneN;
    if (hz) {
      const cw = tracker.canvas.width, ch = tracker.canvas.height;
      const ax = X(hz.x0 * cw), bx = X(hz.x1 * cw);
      g.strokeStyle = 'rgba(61,220,132,0.9)'; g.lineWidth = 2; g.setLineDash([8, 6]);
      g.strokeRect(Math.min(ax, bx), oy + hz.y0 * ch * k, Math.abs(bx - ax), (hz.y1 - hz.y0) * ch * k); g.setLineDash([]);
    }
    // todas las candidatas (amarillo) y la elegida (verde)
    const f = d.ring[d.ring.length - 1];
    if (f) {
      const best = d.findBall(f, d.searchHint || d.lastBallPos || null, { all: true });
      if (best) {
        for (const o of best.others || []) { g.strokeStyle = 'rgba(255,176,32,0.8)'; g.lineWidth = 2; g.beginPath(); g.arc(X(o.x), oy + o.y * k, o.r * k + 6, 0, 7); g.stroke(); }
        g.strokeStyle = '#3ddc84'; g.lineWidth = 3; g.beginPath(); g.arc(X(best.x), oy + best.y * k, best.r * k + 8, 0, 7); g.stroke();
      }
    }
    void last;
  };
  (async () => {
    try {
      tracker = await startRigTracker(video, { onShot: (m) => { lastRead = m; } });
      if (closed) { tracker.dispose(); return; }
      timer = setInterval(() => { info.textContent = report(); draw(); }, 500);
    } catch (e) {
      info.textContent = 'No se pudo abrir la cámara:\n' + LiveTracker.explain(e) + '\n\n' + (LiveTracker.LOG || []).join('\n');
    }
  })();
  return ctl;
}
