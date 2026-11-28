// ─────────────────────────────────────────────────────────────
//  CARRY · Montaje del trípode: elección de la mejor cámara y
//  memoria de la posición (el iPhone siempre está en el mismo sitio)
// ─────────────────────────────────────────────────────────────
import { Settings } from './state.js';
import { FAKE, fakeEnumerate, fakeStream } from './fakecam.js';
import { LiveTracker } from './tracker.js';

// Clasifica la cámara por su nombre (Safari en español o inglés)
export function classify(label = '') {
  const l = label.toLowerCase();
  if (/front|delanter|frontal|facetime/.test(l)) return 'front';
  if (/dual|triple/.test(l)) return 'virtual'; // cambian de lente solas: se evitan
  if (/ultra/.test(l)) return 'ultra';
  if (/tele/.test(l)) return 'tele';
  if (/back|trasera|rear|posterior/.test(l)) return 'wide';
  return 'other';
}
export const KIND_LABEL = { ultra: 'Trasera ultra gran angular 0,5×', wide: 'Trasera principal 1×', tele: 'Teleobjetivo', front: 'Delantera (selfie)', virtual: 'Trasera automática', other: 'Cámara' };
// Campo de visión horizontal aproximado (iPhone 17 Pro, vídeo 16:9)
export const KIND_FOV = { ultra: 106, wide: 70, tele: 20, front: 78, virtual: 70, other: 70 };

export const Rig = {
  get() { return Settings.data.rig || null; },
  save(patch) { Settings.set('rig', { ...(Settings.data.rig || {}), ...patch, ts: Date.now() }); },
  clear() { Settings.set('rig', null); },
};

export async function enumerateCams() {
  if (FAKE) return fakeEnumerate();
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; }
}

export async function openStream(deviceId, { fps = 60, height = 1080, facing } = {}) {
  if (FAKE) return fakeStream(deviceId);
  const v = { frameRate: { ideal: fps, min: 24 }, height: { ideal: height }, width: { ideal: Math.round((height * 16) / 9) } };
  if (deviceId) v.deviceId = { exact: deviceId }; else v.facingMode = facing || 'environment';
  try { return await navigator.mediaDevices.getUserMedia({ audio: false, video: v }); }
  catch { return navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing || 'environment' } }); }
}

// Abre una cámara un momento y mide fps reales, resolución y luz.
// El vídeo tiene que estar en la página (iOS no decodifica vídeos fuera del documento).
export async function probeCamera(dev) {
  const video = document.createElement('video');
  video.style.cssText = 'position:fixed;right:0;bottom:0;width:160px;height:90px;opacity:0.06;pointer-events:none;z-index:1';
  document.body.appendChild(video);
  const kind = classify(dev.label);
  const T = new LiveTracker(video, { workW: 320 });
  try {
    await T.start({ deviceId: dev.deviceId, facing: kind === 'front' ? 'user' : 'environment', height: 1080 });
    await new Promise((r) => setTimeout(r, 300));
    const fps = (await T.measureFps(1000)) || T.settings?.frameRate || 0;
    const s = T.settings || {};
    return { deviceId: dev.deviceId, label: dev.label || T.camLabelRaw, kind: classify(dev.label || T.camLabelRaw), fps: Math.round(fps), width: s.width || video.videoWidth, height: s.height || video.videoHeight, luma: Math.round(T.stats?.meanLuma || 0) };
  } finally {
    T.dispose();
    video.remove();
    await new Promise((r) => setTimeout(r, 350)); // dar tiempo a iOS a soltar la cámara
  }
}

// Puntuación: fps (lo más importante: más fotogramas de la bola en vuelo),
// campo de visión (la bola cruza más imagen) y resolución
export function scoreCam(p, priority = 'precision') {
  const fov = { ultra: 1.0, wide: 0.82, front: 0.7, virtual: 0.55, tele: 0.15, other: 0.5 }[p.kind] ?? 0.5;
  const f = Math.min(p.fps, 60) / 60;
  const res = Math.min(1, (p.height || 720) / 1080) * 0.15 + 0.85;
  let s = f * f * fov * res;
  if (priority === 'screen') s *= p.kind === 'front' ? 2.5 : 0.6;
  return s;
}

// Prueba todas las cámaras y elige la mejor
export async function autoSelect(priority = 'precision', onProgress) {
  // asegurar permiso (para tener nombres de cámara)
  if (!FAKE) {
    const s = await navigator.mediaDevices.getUserMedia({ video: true }); // si falla, el error real llega al asistente
    s.getTracks().forEach((t) => t.stop());
    await new Promise((r) => setTimeout(r, 300));
  }
  // fuera teleobjetivo y cámaras "automáticas" (dual/triple: cambian de lente solas)
  const all = await enumerateCams();
  let cams = all.filter((d) => !['tele', 'virtual'].includes(classify(d.label)));
  if (!cams.length) cams = all;
  const results = [];
  for (let i = 0; i < cams.length; i++) {
    onProgress && onProgress(i, cams.length, cams[i].label);
    try { results.push(await probeCamera(cams[i])); }
    catch (e) { try { await new Promise((r) => setTimeout(r, 600)); results.push(await probeCamera(cams[i])); } catch (e2) { results.push({ deviceId: cams[i].deviceId, label: cams[i].label, kind: classify(cams[i].label), fps: 0, width: 0, height: 0, luma: 0, error: LiveTracker.explain(e2) }); } }
  }
  results.forEach((r) => (r.score = r.error ? -1 : scoreCam(r, priority)));
  results.sort((a, b) => b.score - a.score);
  return results;
}
