// ─────────────────────────────────────────────────────────────
//  CARRY · Golfista 3D con swing animado
//  Esqueleto jerárquico (cadera → tronco → hombros → brazos → manos → palo)
//  y piernas. Los brazos se resuelven con IK de dos huesos hacia el
//  agarre, que recorre el arco del swing en un plano inclinado.
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const lerp = (a, b, t) => a + (b - a) * t;

function mat(color, rough = 0.7, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra }); }
function capsule(r, len, m, seg = 10) {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 6, seg);
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
// Segmento orientado entre dos puntos (para brazos y piernas)
function placeSegment(mesh, a, b, len0) {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  mesh.position.copy(mid);
  const d = b.clone().sub(a);
  const l = d.length();
  mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  mesh.scale.set(1, l / len0, 1);
}
// IK de dos huesos: devuelve la posición del codo/rodilla
function solveIK(a, c, l1, l2, pole) {
  const d = c.clone().sub(a);
  let L = d.length();
  L = Math.min(L, l1 + l2 - 1e-4);
  const dir = d.normalize();
  const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L);
  const hgt = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  return a.clone().add(dir.multiplyScalar(x)).add(p.multiplyScalar(hgt));
}

export class Golfer {
  constructor(opts = {}) {
    this.group = new THREE.Group();
    this.handed = opts.handed || 'R';
    this.shirt = mat(opts.shirt || 0xff5a1f, 0.65);
    this.build();
    this.state = { phase: 'address', t: 0 };
    this.pose = { arm: 0, cock: 0, turn: 0, hips: 0, knee: 0.12, finish: 0, putt: false };
    this.clubKind = 'iron';
    this.update(0);
  }

  build() {
    const skin = mat(0xd8a07a, 0.6), pants = mat(0x26303d, 0.8), shoe = mat(0xf2f2f2, 0.45), sole = mat(0x222222, 0.8);
    const cap = mat(0xf4f4f4, 0.5), belt = mat(0x1a1a1a, 0.5), glove = mat(0xffffff, 0.6), hair = mat(0x3a2a1e, 0.9);
    this.mats = { skin, pants, shoe, cap };
    const G = this.group;
    // cadera y tronco (dentro de "body", que se gira con el jugador)
    this.body = new THREE.Group(); G.add(this.body);
    this.pelvis = new THREE.Group(); this.pelvis.position.y = 0.95; this.body.add(this.pelvis);
    const hip = capsule(0.15, 0.12, pants); hip.rotation.z = Math.PI / 2; hip.scale.set(1, 1, 0.75); this.pelvis.add(hip);
    const beltM = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.05, 18), belt); beltM.position.y = 0.08; beltM.scale.z = 0.72; this.pelvis.add(beltM);
    // columna inclinada (postura de address)
    this.spine = new THREE.Group(); this.spine.position.y = 0.08; this.pelvis.add(this.spine);
    this.chest = new THREE.Group(); this.spine.add(this.chest);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.155, 0.5, 20), this.shirt); torso.position.y = 0.27; torso.scale.z = 0.68; torso.castShadow = true; this.chest.add(torso);
    const shoulders = capsule(0.085, 0.3, this.shirt); shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 0.5; shoulders.scale.set(1, 1, 0.8); this.chest.add(shoulders);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.018, 6, 16), mat(0xffffff, 0.6)); collar.rotation.x = Math.PI / 2; collar.position.y = 0.57; this.chest.add(collar);
    // cabeza
    this.neck = new THREE.Group(); this.neck.position.y = 0.57; this.chest.add(this.neck);
    const neckM = capsule(0.05, 0.06, skin); neckM.position.y = 0.04; this.neck.add(neckM);
    this.head = new THREE.Group(); this.head.position.y = 0.17; this.neck.add(this.head);
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.105, 20, 16), skin); headM.scale.set(0.9, 1.08, 0.98); headM.castShadow = true; this.head.add(headM);
    const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); hairM.rotation.x = 0.25; hairM.position.set(0, 0.0, -0.01); this.head.add(hairM);
    const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.112, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), cap); capTop.position.y = 0.02; this.head.add(capTop);
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.012, 20, 1, false, -Math.PI * 0.45, Math.PI * 0.9), cap); visor.position.set(0, 0.03, 0.055); visor.scale.set(1, 1, 1.35); this.head.add(visor);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.04, 8), skin); nose.rotation.x = Math.PI / 2; nose.position.set(0, -0.01, 0.105); this.head.add(nose);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), skin); ear.position.set(s * 0.095, -0.01, 0); ear.scale.z = 0.6; this.head.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), mat(0x1a1a1a, 0.3)); eye.position.set(s * 0.035, 0.015, 0.093); this.head.add(eye);
    }
    // hombros (puntos de anclaje de los brazos)
    this.shL = new THREE.Object3D(); this.shL.position.set(0.19, 0.5, 0); this.chest.add(this.shL);
    this.shR = new THREE.Object3D(); this.shR.position.set(-0.19, 0.5, 0); this.chest.add(this.shR);
    // brazos (segmentos que se colocan con IK en el mundo del golfista)
    this.L_UP = 0.29; this.L_LO = 0.27;
    const sleeve = this.shirt;
    this.armL = { up: capsule(0.048, this.L_UP, sleeve), lo: capsule(0.04, this.L_LO, skin), hand: new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), glove) };
    this.armR = { up: capsule(0.048, this.L_UP, sleeve), lo: capsule(0.04, this.L_LO, skin), hand: new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), skin) };
    // manga corta: la parte alta del brazo con la camiseta, antebrazo piel
    for (const a of [this.armL, this.armR]) { G.add(a.up, a.lo, a.hand); a.hand.castShadow = true; }
    // piernas
    this.L_TH = 0.46; this.L_SH = 0.45;
    this.legL = { th: capsule(0.07, this.L_TH, pants), sh: capsule(0.058, this.L_SH, pants), foot: this.makeShoe(shoe, sole) };
    this.legR = { th: capsule(0.07, this.L_TH, pants), sh: capsule(0.058, this.L_SH, pants), foot: this.makeShoe(shoe, sole) };
    for (const l of [this.legL, this.legR]) G.add(l.th, l.sh, l.foot);
    // palo
    this.club = new THREE.Group(); G.add(this.club);
    this.buildClub('iron');
    this.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  makeShoe(m, sole) {
    const g = new THREE.Group();
    const top = capsule(0.045, 0.16, m); top.rotation.x = Math.PI / 2; top.position.y = 0.045; top.scale.set(1.05, 1, 0.9);
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.27), sole); s.position.set(0, 0.01, 0.0);
    g.add(top, s);
    return g;
  }

  buildClub(kind) {
    this.club.clear();
    this.clubKind = kind;
    const shaftLen = kind === 'wood' ? 1.08 : kind === 'putter' ? 0.86 : kind === 'wedge' ? 0.89 : 0.95;
    this.shaftLen = shaftLen;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.26, 10), mat(0x111111, 0.9)); grip.position.y = -0.1;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0045, shaftLen, 8), mat(0xd9dde2, 0.25, { metalness: 0.9 })); shaft.position.y = -shaftLen / 2;
    let headM;
    if (kind === 'wood') { headM = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), mat(0x15171a, 0.35, { metalness: 0.6 })); headM.scale.set(1.3, 0.55, 1); headM.position.set(0, -shaftLen - 0.02, 0.05); }
    else if (kind === 'putter') { headM = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.11), mat(0xb8bec6, 0.3, { metalness: 0.9 })); headM.position.set(0, -shaftLen - 0.01, 0.04); }
    else { headM = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.05, 0.085), mat(0xc9ced4, 0.25, { metalness: 0.95 })); headM.position.set(0, -shaftLen - 0.015, 0.035); headM.rotation.x = kind === 'wedge' ? -0.5 : -0.3; }
    this.club.add(grip, shaft, headM);
    this.club.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  setShirt(color) { this.shirt.color.set(color); }
  setClub(id) { const k = id === 'PT' ? 'putter' : ['DR', '3W', '5W', 'HY'].includes(id) ? 'wood' : ['PW', 'GW', 'SW', 'LW'].includes(id) ? 'wedge' : 'iron'; if (k !== this.clubKind) this.buildClub(k); this.pose.putt = k === 'putter'; }

  // Coloca al golfista junto a la bola (de cara a ella, objetivo a su izquierda si es diestro)
  place(ball, aim, groundAt) {
    this.ball = ball.clone();
    const fwd = V(Math.sin(aim), 0, Math.cos(aim));
    const right = V(Math.cos(aim), 0, -Math.sin(aim));
    const side = this.handed === 'L' ? -1 : 1;
    const dist = this.pose.putt ? 0.62 : this.clubKind === 'wood' ? 0.95 : 0.82;
    const p = ball.clone().addScaledVector(right, dist * side);
    p.y = groundAt ? groundAt(p.x, p.z) : ball.y - 0.02;
    this.group.position.copy(p);
    // mirar hacia la bola
    this.group.rotation.set(0, Math.atan2(-right.x * side, -right.z * side), 0);
    if (this.handed === 'L') this.group.scale.set(-1, 1, 1); else this.group.scale.set(1, 1, 1);
    this.fwd = fwd;
    this.update(0);
  }

  // ── Swing ──
  // Devuelve una promesa que se resuelve en el impacto; onDone al terminar
  swing({ fast = false, power = 1, putt = false } = {}) {
    const dur = putt ? { back: 0.55, down: 0.38, follow: 0.5 } : fast ? { back: 0.2, down: 0.14, follow: 0.7 } : { back: 0.9, down: 0.27, follow: 0.75 };
    this.anim = { t: 0, dur, power: Math.max(0.25, Math.min(1.1, power)), putt, impactSent: false };
    return new Promise((res) => { this.anim.onImpact = res; });
  }
  idle() { this.anim = null; this.finishHold = 0; }

  update(dt) {
    const P = this.pose;
    let arm = 0, cock = 0, turn = 0, hips = 0, kneeL = 0.12, kneeR = 0.12, headLook = 0, rise = 0;
    this.time = (this.time || 0) + dt;
    if (this.anim) {
      const A = this.anim;
      A.t += dt;
      const { back, down, follow } = A.dur;
      const pw = A.power;
      const TOP_ARM = A.putt ? 0.35 * pw : (1.9 + 0.35 * pw) * Math.min(1, 0.45 + pw * 0.6);
      const TOP_COCK = A.putt ? 0 : 1.5 * Math.min(1, pw + 0.2);
      const TOP_TURN = A.putt ? 0.05 : 1.35 * Math.min(1, 0.4 + pw * 0.65);
      if (A.t < back) {
        const k = ease(A.t / back);
        arm = TOP_ARM * k; cock = TOP_COCK * Math.max(0, (k - 0.25) / 0.75); turn = TOP_TURN * k; hips = turn * 0.45; kneeR = 0.12 + 0.05 * k;
      } else if (A.t < back + down) {
        const k = (A.t - back) / down;
        const kk = k * k; // acelera hacia el impacto
        arm = TOP_ARM * (1 - kk); cock = TOP_COCK * (1 - Math.pow(k, 3)); turn = TOP_TURN * (1 - kk) - (A.putt ? 0 : 0.25 * kk); hips = TOP_TURN * 0.45 * (1 - k) - (A.putt ? 0 : 0.6 * k);
        kneeL = 0.12 + 0.08 * k;
      } else {
        if (!A.impactSent) { A.impactSent = true; A.onImpact && A.onImpact(); }
        const k = Math.min(1, (A.t - back - down) / follow);
        const ke = 1 - Math.pow(1 - k, 3);
        if (A.putt) { arm = -0.35 * pw * ke; }
        else {
          arm = -2.6 * ke; cock = -1.4 * ke; turn = -0.25 - 1.35 * ke; hips = -0.6 - 0.85 * ke; kneeR = 0.12 + 0.55 * ke; kneeL = 0.2 - 0.1 * ke; rise = 0.04 * ke; headLook = 0.9 * ke;
        }
        if (A.t > back + down + follow + 1.6) { this.anim = null; }
      }
      P.last = { arm, cock, turn, hips, kneeL, kneeR, headLook, rise };
    } else if (P.last && P.last.arm < -0.5) {
      // mantener el finish un momento y volver a address despacio
      const L = P.last;
      const k = Math.min(1, dt * 1.6);
      for (const key of Object.keys(L)) L[key] = lerp(L[key], key === 'kneeL' || key === 'kneeR' ? 0.12 : 0, k);
      ({ arm, cock, turn, hips, kneeL, kneeR, headLook, rise } = L);
    } else {
      // address: respiración y pequeño waggle
      const br = Math.sin(this.time * 1.6) * 0.004;
      rise = br;
      cock = Math.sin(this.time * 0.9) * 0.02;
    }
    this.applyPose({ arm, cock, turn, hips, kneeL, kneeR, headLook, rise });
  }

  applyPose(p) {
    const putt = this.pose.putt;
    const bend = putt ? 0.66 : 0.56; // inclinación del tronco hacia la bola
    // cadera y tronco
    this.pelvis.position.y = 1.02 - (putt ? 0.05 : 0.035) + p.rise;
    this.pelvis.rotation.set(0, -p.hips, 0);
    this.spine.rotation.set(bend, 0, 0);
    this.chest.rotation.set(0, -(p.turn - p.hips), 0);
    this.neck.rotation.set(-bend * 0.6 + (putt ? 0.15 : 0), p.turn * 0.55 - p.hips * 0.2 + p.headLook * 0.6, 0);
    this.group.updateMatrixWorld(true);
    // agarre: arco en el plano del swing alrededor del esternón
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const toLocal = (o) => o.getWorldPosition(V()).applyMatrix4(inv);
    const sL = toLocal(this.shL), sR = toLocal(this.shR);
    const pivot = sL.clone().add(sR).multiplyScalar(0.5);
    // dirección al balón (en espacio local del golfista: la bola está en +z)
    const ballLocal = V(0, 0.02, putt ? 0.62 : this.clubKind === 'wood' ? 0.95 : 0.82);
    const toBall = ballLocal.clone().sub(pivot).normalize();
    const target = V(1, 0, 0); // objetivo a la izquierda del golfista (+x local)
    const axis = target.clone().cross(toBall).normalize();
    const R = putt ? 0.5 : 0.56; // longitud de brazos hasta el agarre
    const handDir = toBall.clone().applyAxisAngle(axis, p.arm);
    const grip = pivot.clone().add(handDir.clone().multiplyScalar(R));
    // brazos
    const pole = V(0, -0.3, -1);
    const elL = solveIK(sL, grip, this.L_UP, this.L_LO, pole.clone().add(V(0.6, 0, 0)));
    const elR = solveIK(sR, grip.clone().add(V(-0.03, -0.02, 0)), this.L_UP, this.L_LO, pole.clone().add(V(-0.8, 0, 0)));
    placeSegment(this.armL.up, sL, elL, this.L_UP + 0.096); placeSegment(this.armL.lo, elL, grip, this.L_LO + 0.08);
    placeSegment(this.armR.up, sR, elR, this.L_UP + 0.096); placeSegment(this.armR.lo, elR, grip, this.L_LO + 0.08);
    this.armL.hand.position.copy(grip); this.armR.hand.position.copy(grip.clone().add(handDir.clone().multiplyScalar(-0.05)));
    // palo: sigue la dirección del brazo + amartillado de muñecas
    const shaftDir = handDir.clone().applyAxisAngle(axis, p.cock + (putt ? 0 : 0.18));
    const lieTilt = putt ? 0 : 0.0;
    void lieTilt;
    this.club.position.copy(grip);
    this.club.quaternion.setFromUnitVectors(V(0, -1, 0), shaftDir);
    // piernas: caderas → pies fijos
    const stance = putt ? 0.17 : this.clubKind === 'wood' ? 0.27 : 0.22;
    const hipW = 0.1;
    const pelvisW = this.pelvis.getWorldPosition(V()).applyMatrix4(inv);
    const hr = -p.hips;
    const hipL = pelvisW.clone().add(V(hipW * Math.cos(hr), -0.06, -hipW * Math.sin(hr)));
    const hipR = pelvisW.clone().add(V(-hipW * Math.cos(hr), -0.06, hipW * Math.sin(hr)));
    const footL = V(stance, 0.09, 0.0), footR = V(-stance, 0.09, 0.0);
    const kL = solveIK(hipL, footL, this.L_TH, this.L_SH, V(0.15, 0, 1).add(V(0, 0, p.kneeL)));
    const kR = solveIK(hipR, footR, this.L_TH, this.L_SH, V(-0.15 + p.kneeR * 1.2, 0, 1));
    placeSegment(this.legL.th, hipL, kL, this.L_TH + 0.14); placeSegment(this.legL.sh, kL, footL, this.L_SH + 0.116);
    placeSegment(this.legR.th, hipR, kR, this.L_TH + 0.14); placeSegment(this.legR.sh, kR, footR, this.L_SH + 0.116);
    this.legL.foot.position.set(stance, 0, 0.03); this.legL.foot.rotation.y = 0.25;
    this.legR.foot.position.set(-stance, 0, 0.03); this.legR.foot.rotation.y = -0.1 + p.kneeR * 0.9;
    this.legR.foot.rotation.x = -p.kneeR * 0.6; // talón derecho se levanta en el finish
  }
}
