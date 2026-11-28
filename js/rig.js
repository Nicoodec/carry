// ─────────────────────────────────────────────────────────────
//  CARRY · Montaje del trípode: elección de la mejor cámara y
//  memoria de la posición (el iPhone siempre está en el mismo sitio)
// ─────────────────────────────────────────────────────────────
import { Settings } from './state.js';
import { FAKE, fakeEnumerate, fakeStream } from './fakecam.js';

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

// Abre una cámara un momento y mide fps reales, resolución y luz
export async function probeCamera(dev, ms = 1300) {
  const stream = await openStream(dev.deviceId, { fps: 60 });
  const track = stream.getVideoTracks()[0];
  try { const caps = track.getCapabilities?.() || {}; if (caps.frameRate?.max) await track.applyConstraints({ frameRate: { ideal: Math.min(60, caps.frameRate.max) } }); } catch {}
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  await video.play().catch(() => {});
  const times = [];
  await new Promise((res) => {
    const end = performance.now() + ms;
    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
      const cb = (now) => { times.push(now); if (now < end) video.requestVideoFrameCallback(cb); else res(); };
      video.requestVideoFrameCallback(cb);
      setTimeout(res, ms + 500);
    } else setTimeout(res, ms);
  });
  let fps = 0;
  if (times.length > 5) fps = (times.length - 1) / ((times[times.length - 1] - times[0]) / 1000);
  const s = track.getSettings?.() || {};
  if (!fps) fps = s.frameRate || 30;
  // luz media
  let luma = 0;
  try {
    const c = document.createElement('canvas'); c.width = 64; c.height = 36;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(video, 0, 0, 64, 36);
    const d = g.getImageData(0, 0, 64, 36).data;
    for (let i = 0; i < d.length; i += 4) luma += (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    luma /= d.length / 4;
  } catch {}
  stream.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  const kind = classify(dev.label || track.label);
  return { deviceId: dev.deviceId, label: dev.label || track.label, kind, fps: Math.round(fps), width: s.width || video.videoWidth, height: s.height || video.videoHeight, luma: Math.round(luma) };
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
  if (!FAKE) { try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach((t) => t.stop()); } catch (e) { throw new Error('Sin permiso de cámara'); } }
  const cams = (await enumerateCams()).filter((d) => classify(d.label) !== 'tele');
  const results = [];
  for (let i = 0; i < cams.length; i++) {
    onProgress && onProgress(i, cams.length, cams[i].label);
    try { results.push(await probeCamera(cams[i])); } catch {}
  }
  results.forEach((r) => (r.score = scoreCam(r, priority)));
  results.sort((a, b) => b.score - a.score);
  return results;
}
