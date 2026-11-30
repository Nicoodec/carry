// ─────────────────────────────────────────────────────────────
//  CARRY · Portada en directo
//  El "hoyo del día" renderizado en 3D con una cámara de
//  retransmisión: grúa lenta alrededor del green, luz de la hora
//  del campo. Cambia cada día.
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { GolfScene } from './render3d.js';
import { COURSES, ARCH, courseLayout, buildHole } from './course.js';

const SCENIC = ['island', 'ocean', 'lake', 'ravine', 'downhill', 'creek', 'plateau', 'punchbowl', 'redan', 'fortress'];

// El hoyo más espectacular de un campo (para portadas y miniaturas)
export function signatureHole(layout, salt = 0) {
  let best = null, bestRank = 99;
  for (const hInfo of layout.holes) {
    const rk = SCENIC.indexOf(hInfo.arch);
    const rank = rk < 0 ? 50 : rk;
    const tie = ((hInfo.number * 7 + salt) % 18) / 100; // desempate estable
    if (rank + tie < bestRank) { bestRank = rank + tie; best = hInfo; }
  }
  return best || layout.holes[0];
}

// Hoyo del día: campo según la fecha y, dentro de él, el hoyo más espectacular
export function holeOfTheDay(date = new Date()) {
  const day = Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000);
  const course = COURSES[day % COURSES.length];
  const layout = courseLayout(course);
  return { course, layout, info: signatureHole(layout, day) };
}

// Toma de grúa alrededor del green en el instante t (s)
export function craneShot(hole, t) {
  const W = hole.world;
  const pin = new THREE.Vector3(hole.pin.x, W.height(hole.pin.x, hole.pin.z), hole.pin.z);
  const tee = new THREE.Vector3(hole.teePos.x, W.height(hole.teePos.x, hole.teePos.z), hole.teePos.z);
  const center = pin.clone().lerp(tee, 0.18);
  const L = tee.distanceTo(pin);
  const R = Math.max(85, Math.min(150, L * 0.8));
  const a0 = Math.atan2(tee.z - pin.z, tee.x - pin.x); // empezar desde detrás del tee
  const a = a0 + t * 0.042 + Math.sin(t * 0.11) * 0.25;
  const r = R * (1 + Math.sin(t * 0.07) * 0.12);
  const hgt = 19 + Math.sin(t * 0.09 + 1) * 4 + L * 0.03;
  const cam = new THREE.Vector3(center.x + Math.cos(a) * r, center.y + hgt, center.z + Math.sin(a) * r);
  const gh = W.height(cam.x, cam.z);
  if (cam.y < gh + 8) cam.y = gh + 8;
  // green en el tercio de arriba (el texto va abajo), horizonte cerca del borde superior
  const tgt = pin.clone().lerp(center, 0.25);
  const dh = Math.hypot(tgt.x - cam.x, tgt.z - cam.z) || 1;
  const look = new THREE.Vector3(tgt.x, cam.y - dh * Math.tan(opts_pitch(hole)), tgt.z);
  return { cam, look };
}
const opts_pitch = (hole) => hole._pitch ?? 0.43;

export class HomeHero {
  constructor(container) {
    this.container = container;
    this.disposed = false;
  }
  async start() {
    const { course, layout, info } = holeOfTheDay();
    this.meta = { course, info, arch: ARCH[info.arch] };
    // un respiro para que la portada se pinte antes de construir el terreno
    await new Promise((r) => setTimeout(r, 120));
    if (this.disposed) return this.meta;
    const hole = buildHole(layout, info, 'yellow', { pinDay: 'home' });
    // la portada siempre con luz bonita: los días grises se ven a la hora dorada
    if (['overcast', 'midday'].includes(hole.course?.time)) hole.course = { ...hole.course, time: 'golden' };
    this.gs = new GolfScene(this.container, { maxFps: 40 });
    this.gs.setLowPower(true);
    await this.gs.loadHole(hole);
    if (this.disposed) { this.gs.dispose(); return this.meta; }
    this.gs.showAim(false);
    if (this.gs.ball) this.gs.ball.visible = false;
    this.gs.anim = {
      t: 0,
      update: (t) => { const { cam, look } = craneShot(hole, t); this.gs.setCam(cam, look, t < 0.05 ? 100 : 1.2); },
    };
    requestAnimationFrame(() => this.container.classList.add('ready'));
    return this.meta;
  }
  pause(v) { if (this.gs) this.gs.paused = v; }
  dispose() {
    this.disposed = true;
    if (this.gs) { this.gs.dispose(); this.gs = null; }
  }
}
