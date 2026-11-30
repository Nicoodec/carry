// ─────────────────────────────────────────────────────────────
//  CARRY · Miniaturas 3D de los campos
//  Cada campo se presenta con una foto real de su hoyo más bonito,
//  renderizada en el propio iPhone (una sola vez) y guardada.
// ─────────────────────────────────────────────────────────────
import { GolfScene } from './render3d.js';
import { courseLayout, buildHole } from './course.js';
import { signatureHole, craneShot } from './hero.js';

const VER = 'v2';
const DBN = 'carry-thumbs', ST = 'img';
let dbp = null;
const db = () => (dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open(DBN, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(ST);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(ST, mode);
    const q = fn(t.objectStore(ST));
    t.oncomplete = () => res(q && q.result);
    t.onerror = () => rej(t.error);
  });
}

const mem = new Map();
let queue = Promise.resolve();
let scene = null, host = null, idleTimer = 0;

function getScene() {
  if (scene) return scene;
  host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:640px;height:400px;pointer-events:none';
  document.body.appendChild(host);
  scene = new GolfScene(host, { maxFps: 1 });
  scene.paused = true; // se pinta a mano
  scene.renderer.setPixelRatio(1);
  scene.resize();
  return scene;
}
function releaseSoon() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (scene) { scene.dispose(); scene = null; host.remove(); host = null; } }, 4000);
}

async function render(course) {
  const layout = courseLayout(course);
  const info = signatureHole(layout);
  const hole = buildHole(layout, info, 'yellow', { pinDay: 'thumb' });
  if (['overcast', 'midday'].includes(hole.course?.time)) hole.course = { ...hole.course, time: 'golden' };
  hole._pitch = 0.3; // miniatura: algo más de cielo
  const gs = getScene();
  await gs.loadHole(hole);
  gs.showAim(false);
  if (gs.ball) gs.ball.visible = false;
  const { cam, look } = craneShot(hole, 7);
  gs.camState.pos.copy(cam); gs.camState.look.copy(look);
  gs.camGoal.pos.copy(cam); gs.camGoal.look.copy(look);
  gs.frame(); gs.frame();
  const url = gs.renderer.domElement.toDataURL('image/jpeg', 0.84);
  releaseSoon();
  return url;
}

// Devuelve (y guarda) la miniatura de un campo; las peticiones se hacen de una en una
export function courseThumb(course) {
  const key = `${course.id}:${VER}`;
  if (mem.has(key)) return Promise.resolve(mem.get(key));
  const job = queue.then(async () => {
    if (mem.has(key)) return mem.get(key);
    let url = null;
    try { url = await idb('readonly', (s) => s.get(key)); } catch {}
    if (!url) {
      await new Promise((r) => setTimeout(r, 30)); // dejar respirar a la interfaz
      url = await render(course);
      try { await idb('readwrite', (s) => s.put(url, key)); } catch {}
    }
    mem.set(key, url);
    return url;
  });
  queue = job.catch(() => null);
  return job;
}
