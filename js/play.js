// ─────────────────────────────────────────────────────────────
//  CARRY · Simulador: rondas en campo par 3 y campo de prácticas
// ─────────────────────────────────────────────────────────────
import { h, Units, clamp, lerp, DEG, mean } from './util.js';
import { GolfScene } from './render3d.js';
import { buildHole, buildRange, courseLayout, COURSES, THEMES, TEES, ARCH, playsLike } from './course.js';
import { simulateShot, airDensity, SURF, GROUND, puttSpeedFor, flatWorld } from './physics.js';
import { swingToImpact, impactToBall, stockImpact, estimateFromMeasurement, puttImpact } from './clubs.js';
import { Settings, Rounds, Shots, Records, newId } from './state.js';
import { modal, toast, tiles, icon, seg, celebrate, countUp } from './ui.js';
import { sfxStrike, sfxLand, sfxCup, sfxTree, sfxCheer, say, ambience, unlockAudio, sfxUI } from './audio.js';
import { CameraSource } from './lm.js';
import { compactTrajectory, drawSide, drawTop } from './charts.js';
import { renderGuide } from './guide.js';

const SIM_TILES = ['ballSpeed', 'vla', 'hla', 'spin', 'carry', 'total', 'height', 'toPin'];
const RANGE_TILES = ['clubSpeed', 'ballSpeed', 'vla', 'spin', 'carry', 'total', 'carrySide', 'height'];
export const PCOLORS = ['#ff5a1f', '#4aa3ff', '#3ddc84', '#ffb020'];
const NAMES = { '-3': 'Albatros', '-2': '¡Eagle!', '-1': '¡Birdie!', 0: 'Par', 1: 'Bogey', 2: 'Doble bogey', 3: 'Triple bogey' };

export class PlayMode {
  constructor(root, nav, opts) {
    this.root = root; this.nav = nav; this.opts = opts;
    this.isRange = opts.mode === 'range';
    this.source = opts.source || Settings.data.shotSource;
    this.game = opts.game || 'stroke'; // stroke | ctp (más cerca de bandera)
    const names = (opts.players || []).map((x) => String(x).trim()).filter(Boolean);
    this.playerNames = names.length ? names.slice(0, 4) : [Settings.data.playerName || 'Jugador'];
  }

  // ═════════════════ montaje ═════════════════
  async mount() {
    unlockAudio();
    const r = this.root;
    r.innerHTML = '';
    this.gl = h('div', { class: 'gl' });
    this.labels = h('div', {});
    this.pinLabel = h('div', { class: 'label3d pin' }, '');
    this.aimLabel = h('div', { class: 'label3d aim' }, '');
    this.labels.append(this.pinLabel, this.aimLabel);
    this.loader = h('div', { class: 'loader' }, h('div', { class: 'ball' }), h('div', { class: 't' }, 'Preparando…'), h('div', { class: 's' }, ''));
    this.buildHUD();
    r.append(this.gl, this.labels, this.hudTop, this.distPanel, this.minimapEl, this.hudBottom, this.shotPanel, this.loader);
    this.gs = new GolfScene(this.gl);
    this.gs.onFrame = () => this.updateLabels();
    if (this.source === 'camera') this.gs.setLowPower(true);
    this.bindAimGesture();
    if (this.source === 'camera') {
      this.cam = new CameraSource(r, (m) => this.onCameraMeasure(m));
      this.cam.armInfo = () => this.armSpeech();
      this.cam.onQueued = () => { this.skip = true; }; // ya hay otro golpe esperando: acelerar la animación
      this.cam.start().then(() => this.cam.openCalib(true));
    }
    if (this.isRange) {
      this.round = null;
      await this.loadRange();
    } else {
      this.layout = courseLayout(COURSES.find((c) => c.id === this.opts.courseId) || COURSES[0]);
      const holes = this.opts.holes || this.layout.holes.map((x) => x.number);
      this.players = this.playerNames.map((name, i) => ({ name, color: PCOLORS[i], scores: {}, putts: {}, gir: {}, ctp: {}, cur: null }));
      this.round = {
        id: newId(), courseId: this.layout.id, courseName: this.layout.name, tee: this.opts.tee || Settings.data.tee,
        holes, game: this.game, players: this.players.map((p) => ({ name: p.name, scores: p.scores, putts: p.putts, gir: p.gir, ctp: p.ctp })),
        scores: this.players[0].scores, putts: this.players[0].putts, gir: this.players[0].gir,
        startTs: Date.now(), done: false, source: this.source,
      };
      this.pi = 0;
      this.holeIdx = 0;
      await this.loadHole(holes[0]);
    }
  }
  unmount() {
    ambience(false);
    if (this.cam) this.cam.stop();
    if (this.gs) this.gs.dispose();
    this.root.innerHTML = '';
  }

  // ═════════════════ HUD ═════════════════
  buildHUD() {
    this.holeCard = h('div', { class: 'holecard glass' });
    this.windBox = h('div', { class: 'windbox glass', html: '' });
    this.hudTop = h('div', { class: 'hud-top' }, this.holeCard, h('div', { class: 'sp' }), this.windBox);
    this.distPanel = h('div', { class: 'distpanel glass' });
    this.minimap = h('canvas');
    this.minimapEl = h('div', { class: 'minimap glass' }, this.minimap);
    this.minimap.addEventListener('pointerdown', (e) => this.onMinimapTap(e));
    this.clubName = h('div', { class: 'cl' });
    const clubSel = h('div', { class: 'clubsel glass' },
      h('button', { class: 'btn icon ghost', onclick: () => this.cycleClub(-1) }, '‹'),
      this.clubName,
      h('button', { class: 'btn icon ghost', onclick: () => this.cycleClub(1) }, '›'));
    this.clubName.onclick = () => this.pickClub();
    this.btnView = h('button', { class: 'btn glass', onclick: () => this.toggleView() }, icon('eye'));
    this.btnSlope = h('button', { class: 'btn glass hidden', onclick: () => this.toggleSlopes() }, icon('slope'));
    this.btnCard = h('button', { class: 'btn glass', onclick: () => this.isRange ? this.showRangeSession() : this.showScorecard() }, icon(this.isRange ? 'list' : 'card'));
    this.btnMenu = h('button', { class: 'btn glass', onclick: () => this.showMenu() }, icon('menu'));
    this.hudBottom = h('div', { class: 'hud-bottom' }, clubSel, h('div', { class: 'sp' }), h('div', { class: 'toolbar' }, this.btnSlope, this.btnView, this.btnCard, this.btnMenu));
    this.shotPanel = h('div', { class: 'shotpanel glass hide' });
    this.shotPanel.onclick = () => this.shotPanel.classList.add('hide');
    // Swing virtual
    this.swingFill = h('div', { class: 'fill' });
    this.swingKnob = h('div', { class: 'knob' });
    this.swingPct = h('div', { class: 'pct num' }, '');
    this.swingPad = h('div', { class: 'swingpad glass' }, h('div', { class: 'track' }, this.swingFill), h('div', { class: 'sweet', style: 'bottom:34px' }), this.swingKnob, this.swingPct, h('div', { class: 'lbl' }, 'TIRA ↓ · LANZA ↑'));
    this.bindSwing(this.swingPad);
  }

  showLoader(t, s) { this.loader.classList.remove('hidden'); this.loader.querySelector('.t').textContent = t; this.loader.querySelector('.s').textContent = s || ''; }
  hideLoader() { this.loader.classList.add('hidden'); }

  // ═════════════════ carga de hoyos ═════════════════
  makeEnv(theme, themeKey) {
    const mode = Settings.data.windMode;
    let ws = 0;
    if (mode !== 'calm') {
      const [a, b] = theme.wind;
      ws = lerp(a, b, Math.random()) * (mode === 'strong' ? 1.6 : 1);
    }
    const wd = Math.random() * Math.PI * 2;
    const tempC = Settings.data.tempC ?? 20;
    const altitude = theme.altitude ?? 100; void themeKey;
    return { tempC, altitude, humidity: 55, rho: airDensity(tempC, altitude, 55), windSpeed: ws, windDir: wd };
  }

  async loadHole(num) {
    const info = this.layout.holes[num - 1];
    this.showLoader(`Hoyo ${num} · ${ARCH[info.arch]?.name || ''}`, `${this.layout.name} · Par 3 · ${Units.d(info.length * TEES[this.round.tee].scale, 0)} ${Units.dl()} · ${ARCH[info.arch]?.desc || ''}`);
    await new Promise((r) => setTimeout(r, 60));
    const hole = buildHole(this.layout, info, this.round.tee, { pinDay: this.round.id });
    this.hole = hole;
    this.env = this.makeEnv(hole.theme, hole.themeKey);
    await this.gs.loadHole(hole);
    this.gs.wind = { speed: this.env.windSpeed, dir: this.env.windDir };
    GROUND.firmness = Settings.data.firmness || 1;
    // estado de hoyo de cada jugador; honor: mejor resultado en el hoyo anterior
    const prevN = this.round.holes[this.holeIdx - 1];
    this.order = this.players.map((_, i) => i);
    if (prevN != null) this.order.sort((a, b) => ((this.players[a].scores[prevN] ?? 99) - (this.players[b].scores[prevN] ?? 99)) || a - b);
    for (const p of this.players) p.cur = { strokes: 0, putts: 0, ball: [hole.teePos.x, 0, hole.teePos.z], lie: 'tee', prev: null, history: [], onGreenIn: null, done: false };
    this.pi = this.order[0];
    this.cur = this.players[this.pi].cur;
    this.cur.aim = this.angleToPin();
    this.club = this.suggestClub();
    this.gs.placeBall(this.cur.ball[0], this.cur.ball[2]);
    this.gs.clearTracers();
    this.drawMinimapBase();
    this.updateHUD();
    this.updateAim(true);
    this.hideLoader();
    ambience(true, hole.themeKey);
    if (Settings.data.flyover) {
      this.busy = true;
      this.gs.showAim(false);
      this.banner(`Hoyo ${num}`, `${ARCH[hole.arch]?.name || ''} · Par 3 · ${Units.d(hole.yards, 0)} ${Units.dl()} · HCP ${info.hcp}`, 3200);
      if (ARCH[hole.arch]) say(`Hoyo ${num}. ${ARCH[hole.arch].name}. ${Math.round(+Units.d(hole.yards, 0))} ${Units.dist === 'yd' ? 'yardas' : 'metros'}.`);
      await this.gs.flyover(4.2);
      this.busy = false;
    }
    if (this.players.length > 1) this.announceTurn();
    this.updateOthers();
    this.readyForShot();
  }

  // ═════════════════ turnos (multijugador) ═════════════════
  get player() { return this.players ? this.players[this.pi] : null; }
  announceTurn() {
    const p = this.player;
    this.banner(`Turno de ${p.name}`, this.game === 'ctp' ? 'Más cerca de bandera' : `Golpe ${this.cur.strokes + 1} · ${Units.d(this.distToPin(), 0)} ${Units.dl()}`, 1800, p.color);
    say(`Turno de ${p.name}`);
  }
  updateOthers() {
    if (!this.players || this.players.length < 2) { this.gs.setOthers([]); return; }
    this.gs.setOthers(this.players.filter((p, i) => i !== this.pi && !p.cur.done).map((p) => ({ x: p.cur.ball[0], z: p.cur.ball[2], color: p.color, name: p.name })));
  }
  // Elige quién juega: primero los que siguen en el tee (por honor), después el más alejado
  async nextTurn() {
    const alive = this.players.map((p, i) => i).filter((i) => !this.players[i].cur.done);
    if (!alive.length) return this.endHoleForAll();
    let next;
    const onTee = this.order.filter((i) => alive.includes(i) && this.players[i].cur.strokes === 0);
    if (onTee.length) next = onTee[0];
    else {
      const pin = this.pinPos();
      next = alive.sort((a, b) => Math.hypot(this.players[b].cur.ball[0] - pin.x, this.players[b].cur.ball[2] - pin.z) - Math.hypot(this.players[a].cur.ball[0] - pin.x, this.players[a].cur.ball[2] - pin.z))[0];
    }
    const changed = next !== this.pi;
    this.pi = next;
    this.cur = this.players[next].cur;
    this.gs.placeBall(this.cur.ball[0], this.cur.ball[2]);
    this.cur.aim = this.angleToPin();
    this.updateOthers();
    if (changed && this.players.length > 1) { this.announceTurn(); await new Promise((r) => setTimeout(r, 600)); }
    this.readyForShot();
  }
  async endHoleForAll() {
    this.holeIdx++;
    if (this.holeIdx >= this.round.holes.length) return this.finishRound();
    this.gs.showSlopes(false); this.slopesOn = false;
    await this.loadHole(this.round.holes[this.holeIdx]);
  }

  async loadRange() {
    this.showLoader('Campo de prácticas', 'Dianas a 50, 80, 110, 140, 170, 200 y 240 m');
    await new Promise((r) => setTimeout(r, 60));
    const hole = buildRange();
    this.hole = hole;
    this.env = this.makeEnv(THEMES.parkland, 'parkland');
    if (Settings.data.windMode === 'auto') this.env.windSpeed *= 0.6;
    await this.gs.loadHole(hole);
    this.gs.wind = { speed: this.env.windSpeed, dir: this.env.windDir };
    this.target = 3;
    this.rangeShots = [];
    this.session = newId();
    this.cur = { strokes: 0, ball: [0, 0, 0], lie: 'mat', history: [] };
    this.cur.aim = Math.atan2(hole.targets[this.target].x, hole.targets[this.target].d);
    this.club = this.suggestClub();
    this.gs.placeBall(0, 0);
    this.drawMinimapBase();
    this.updateHUD();
    this.updateAim(true);
    this.hideLoader();
    ambience(true, 'parkland');
    this.readyForShot();
  }

  // ═════════════════ utilidades de hoyo ═════════════════
  pinPos() {
    if (this.isRange) { const t = this.hole.targets[this.target]; return { x: t.x, z: t.d }; }
    return this.hole.pin;
  }
  angleToPin() { const p = this.pinPos(); return Math.atan2(p.x - this.cur.ball[0], p.z - this.cur.ball[2]); }
  distToPin() { const p = this.pinPos(); return Math.hypot(p.x - this.cur.ball[0], p.z - this.cur.ball[2]); }
  isPutting() {
    if (this.isRange) return false;
    const lie = this.cur.lie;
    return lie === 'green' || (lie === 'fringe' && this.distToPin() < 14);
  }
  playsLikeDist() {
    const W = this.hole.world, p = this.pinPos();
    const dz = W.height(p.x, p.z) - W.height(this.cur.ball[0], this.cur.ball[2]);
    const head = -this.env.windSpeed * Math.cos(this.env.windDir - this.cur.aim);
    return playsLike(this.distToPin(), dz, head) * (1 - (this.env.altitude / 1000) * 0.065) * (1 / ((SURF[this.cur.lie] || SURF.fairway).spd || 1) ** 0.6);
  }

  // Carry esperado por palo y potencia (cache)
  carryFor(clubId, power = 1) {
    this._carry ||= {};
    const key = clubId + ':' + power.toFixed(2) + ':' + this.env.rho.toFixed(3);
    if (this._carry[key] != null) return this._carry[key];
    const c = Settings.clubs.find((x) => x.id === clubId);
    if (!c || c.kind === 'putter') return 0;
    const b = impactToBall(c, { ...stockImpact(c, power), lie: 'fairway' });
    const r = simulateShot(b, { ...this.env, windSpeed: 0 }, flatWorld('fairway'));
    this._carry[key] = r.carry;
    return r.carry;
  }
  suggestClub() {
    if (this.isPutting()) return 'PT';
    const d = this.playsLikeDist();
    const bag = Settings.bagClubs.filter((c) => c.kind !== 'putter');
    // el palo más corto cuyo carry completo cubra la distancia (con pequeño margen)
    let best = bag[bag.length - 1].id;
    for (let i = bag.length - 1; i >= 0; i--) {
      if (this.carryFor(bag[i].id) >= d * 0.97) { best = bag[i].id; break; }
      best = bag[i].id;
    }
    // en el campo de prácticas no hay bandera "real": mismo criterio
    return best;
  }
  // Potencia necesaria para la distancia con el palo actual
  powerFor(clubId, dist) {
    const full = this.carryFor(clubId, 1);
    if (dist >= full) return 1;
    let lo = 0.1, hi = 1;
    for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (this.carryFor(clubId, +m.toFixed(2)) < dist) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // ═════════════════ HUD ═════════════════
  updateHUD() {
    const hole = this.hole;
    if (this.isRange) {
      const t = hole.targets[this.target];
      this.holeCard.innerHTML = '';
      this.holeCard.append(h('div', { class: 'hn' }, h('small', {}, 'Prácticas'), `${this.rangeShots.length}`), h('div', { class: 'col' }, 'Diana ', h('b', {}, `${Units.d(t.d, 0)} ${Units.dl()}`), h('br'), 'Golpes en sesión'));
    } else {
      const toPar = this.scoreToPar();
      this.holeCard.innerHTML = '';
      const p = this.player;
      this.holeCard.append(
        h('div', { class: 'hn' }, h('small', {}, 'Hoyo'), hole.number),
        h('div', { class: 'col' },
          this.players.length > 1 ? h('div', { class: 'pname', style: `color:${p.color}` }, '● ' + p.name) : null,
          'Par ', h('b', {}, hole.par), ' · HCP ', h('b', {}, hole.info.hcp), h('br'),
          this.game === 'ctp' ? h('span', {}, 'Puntos ', h('b', {}, this.ctpPoints(this.pi))) : h('span', {}, 'Golpe ', h('b', {}, this.cur.strokes + 1), ' · Total ', h('b', {}, toPar === 0 ? 'E' : toPar > 0 ? '+' + toPar : toPar))),
      );
    }
    // viento relativo a la dirección de juego
    const rel = this.env.windDir - this.cur.aim;
    const kmh = this.env.windSpeed * 3.6;
    this.windBox.innerHTML = `<svg viewBox="0 0 40 40" style="transform:rotate(${(-rel * 180) / Math.PI + 180}deg)"><circle cx="20" cy="20" r="18" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.22)"/><path d="M20 5 L27 21 L20 17 L13 21 Z" fill="#4aa3ff"/><path d="M20 17 V34" stroke="#4aa3ff" stroke-width="3" stroke-linecap="round"/></svg>`;
    const head = -Math.cos(rel);
    const wtxt = kmh < 1 ? 'Calma' : Math.abs(head) > 0.7 ? (head > 0 ? 'En contra' : 'A favor') : Math.sin(rel) > 0 ? 'Cruzado →' : '← Cruzado';
    this.windBox.append(h('div', { class: 'wv' }, Units.speed === 'mph' ? `${(kmh / 1.609).toFixed(0)} mph` : `${kmh.toFixed(0)} km/h`, h('small', {}, wtxt)));
    // distancias
    const d = this.distToPin(), pl = this.playsLikeDist();
    const lie = SURF[this.cur.lie] || SURF.fairway;
    this.distPanel.innerHTML = '';
    this.distPanel.append(
      h('div', { class: 'sub' }, this.isRange ? 'A la diana' : 'A bandera'),
      h('div', { class: 'big' }, Units.d(d, this.isPutting() ? 1 : 0), h('small', {}, Units.dl())),
      this.isPutting() ? h('div', { class: 'sub' }, 'Desnivel ', h('b', {}, this.elevText())) : h('div', { class: 'sub' }, 'Juega como ', h('b', {}, `${Units.d(pl, 0)} ${Units.dl()}`)),
      h('div', { class: 'lie' }, h('i', { style: `background:${lie.color}` }), lie.name, !['tee', 'fairway', 'green', 'mat', 'fringe'].includes(this.cur.lie) ? h('span', { class: 'muted' }, ` · ${Math.round((lie.spd || 1) * 100)}%`) : null),
    );
    this.updateClubLabel();
    this.btnSlope.classList.toggle('hidden', !this.isPutting());
  }
  elevText() {
    const W = this.hole.world, p = this.pinPos();
    const dz = W.height(p.x, p.z) - W.height(this.cur.ball[0], this.cur.ball[2]);
    const cm = Math.round(dz * 100);
    return cm === 0 ? 'llano' : cm > 0 ? `↑ ${cm} cm` : `↓ ${-cm} cm`;
  }
  updateClubLabel() {
    const c = Settings.clubs.find((x) => x.id === this.club);
    this.clubName.innerHTML = '';
    if (this.club === 'PT') this.clubName.append(h('b', {}, 'Putter'), h('small', {}, `${Units.d(this.distToPin(), 1)} ${Units.dl()}`));
    else this.clubName.append(h('b', {}, c?.name || this.club), h('small', {}, `${Units.d(this.carryFor(this.club), 0)} ${Units.dl()} carry`));
  }
  scoreToPar(pi = this.pi) {
    let s = 0;
    const sc = this.players ? this.players[pi].scores : this.round?.scores || {};
    for (const [n, v] of Object.entries(sc)) s += v - this.layout.holes[n - 1].par;
    return s;
  }
  // Más cerca de bandera: 1 punto por hoyo ganado (3 por hoyo en uno)
  ctpPoints(pi) {
    let pts = 0;
    for (const n of this.round.holes) {
      const ds = this.players.map((p) => p.ctp[n]);
      if (ds.some((d) => d == null)) continue;
      const best = Math.min(...ds);
      if (best === Infinity) continue;
      if (ds[pi] === best) pts += best === 0 ? 3 : 1;
    }
    return pts;
  }
  cycleClub(dir) {
    const bag = Settings.bagClubs.map((c) => c.id);
    let i = bag.indexOf(this.club);
    i = clamp(i + dir, 0, bag.length - 1);
    this.club = bag[i];
    sfxUI();
    this.updateClubLabel();
    this.updateAim();
    this.updateInputMode();
  }
  pickClub() {
    const bag = Settings.bagClubs;
    const close = modal(h('div', {}, h('h3', {}, 'Elegir palo'),
      h('div', { class: 'list' }, ...bag.map((c) => h('button', { class: 'row', style: 'width:100%;text-align:left', onclick: () => { this.club = c.id; close(); this.updateClubLabel(); this.updateAim(); this.updateInputMode(); } },
        h('div', { class: 'lbl' }, h('b', {}, c.name), h('small', {}, c.kind === 'putter' ? 'Green' : `Carry ${Units.d(this.carryFor(c.id), 0)} · total ≈ ${Units.d(this.carryFor(c.id) * 1.04, 0)} ${Units.dl()}`)),
        c.id === this.club ? h('span', { class: 'chip', style: 'color:#ff5a1f' }, 'Actual') : null)))));
  }

  // ═════════════════ apuntado ═════════════════
  bindAimGesture() {
    let sx = null, a0 = 0, moved = false;
    this.gl.addEventListener('pointerdown', (e) => { if (this.busy) { this.skip = true; return; } sx = e.clientX; a0 = this.cur?.aim || 0; moved = false; });
    this.gl.addEventListener('pointermove', (e) => {
      if (sx == null || this.busy) return;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 3) moved = true;
      const k = this.isPutting() ? 0.0009 : 0.0028;
      this.cur.aim = a0 + dx * k * (this.gs.camera.fov / 50);
      this.updateAim();
    });
    const end = () => { if (moved) this.updateHUD(); sx = null; };
    this.gl.addEventListener('pointerup', end);
    this.gl.addEventListener('pointercancel', end);
  }
  updateAim(instant) {
    if (!this.cur || !this.gs.hole) return;
    let carry;
    if (this.club === 'PT') carry = Math.min(this.distToPin(), 30);
    else carry = this.targetPower != null ? this.carryFor(this.club, this.targetPower) : Math.min(this.carryFor(this.club), this.distToPin() * 1.15 + 5);
    this.gs.setAim(this.cur.aim, carry, this.cur.ball);
    if (!this.busy) this.gs.placeGolfer(this.cur.aim, this.club, this.player?.color || '#ff5a1f', Settings.data.handed === 'L' ? 'L' : 'R');
    this.aimCarry = carry;
    if (!this.busy) this.gs.view(this.isPutting() ? (this.greenTop ? 'greenTop' : 'green') : this.topView ? 'top' : 'address', { instant });
    this.drawMinimap();
  }
  onMinimapTap(e) {
    if (this.busy || !this.mm) return;
    const r = this.minimap.getBoundingClientRect();
    const p = this.mm.inv((e.clientX - r.left), (e.clientY - r.top));
    this.cur.aim = Math.atan2(p[0] - this.cur.ball[0], p[1] - this.cur.ball[2]);
    if (this.isRange) {
      // elegir la diana más cercana al toque
      let best = 0, bd = Infinity;
      this.hole.targets.forEach((t, i) => { const d = Math.hypot(t.x - p[0], t.d - p[1]); if (d < bd) { bd = d; best = i; } });
      if (bd < 25) { this.target = best; this.cur.aim = this.angleToPin(); this.club = this.suggestClub(); }
    }
    this.updateAim();
    this.updateHUD();
  }
  toggleView() {
    if (this.isPutting()) this.greenTop = !this.greenTop;
    else this.topView = !this.topView;
    this.updateAim();
  }
  toggleSlopes() { this.slopesOn = !this.slopesOn; this.gs.showSlopes(this.slopesOn); this.btnSlope.classList.toggle('primary', this.slopesOn); }

  // ═════════════════ minimapa ═════════════════
  drawMinimapBase() {
    const c = this.minimap;
    const r = this.minimapEl.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 2);
    c.width = Math.max(10, r.width * dpr); c.height = Math.max(10, r.height * dpr);
    const hole = this.hole;
    // orientación: del tee a la bandera hacia arriba
    const tee = hole.teePos, pin = this.isRange ? { x: 0, z: 260 } : hole.pin;
    const ang = Math.atan2(pin.x - tee.x, pin.z - tee.z);
    const len = Math.hypot(pin.x - tee.x, pin.z - tee.z) + 50;
    const s = Math.min((c.height * 0.92) / len, (c.width * 0.95) / 90);
    const cx = (tee.x + pin.x) / 2, cz = (tee.z + pin.z) / 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    // mundo → minimapa
    const fwd = (x, z) => { const dx = x - cx, dz = z - cz; const u = dx * ca - dz * sa, v = dx * sa + dz * ca; return [c.width / 2 + u * s, c.height / 2 - v * s]; };
    const inv = (px, py) => { const u = (px * dpr - c.width / 2) / s, v = -(py * dpr - c.height / 2) / s; return [cx + u * ca + v * sa, cz - u * sa + v * ca]; };
    this.mm = { fwd, inv, s, dpr, ang };
    const base = document.createElement('canvas'); base.width = c.width; base.height = c.height;
    const g = base.getContext('2d');
    g.fillStyle = '#20301c'; g.fillRect(0, 0, c.width, c.height);
    const src = this.gs.surfaceCanvas;
    if (src) {
      const { minX, minZ, cell } = hole.grid;
      // transformación afín del raster (i,j) → minimapa
      const o = fwd(minX, minZ), ex = fwd(minX + cell, minZ), ez = fwd(minX, minZ + cell);
      g.setTransform(ex[0] - o[0], ex[1] - o[1], ez[0] - o[0], ez[1] - o[1], o[0], o[1]);
      g.imageSmoothingEnabled = true;
      g.drawImage(src, 0, 0);
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    // árboles
    g.fillStyle = 'rgba(16,40,16,0.85)';
    for (const t of hole.trees) { const p = fwd(t.x, t.z); g.beginPath(); g.arc(p[0], p[1], Math.max(1.2, t.r * s * 0.8), 0, 7); g.fill(); }
    this.mmBase = base;
    this.drawMinimap();
  }
  drawMinimap() {
    if (!this.mm || !this.mmBase) return;
    const c = this.minimap, g = c.getContext('2d');
    const { fwd, dpr } = this.mm;
    g.drawImage(this.mmBase, 0, 0);
    // trazados del hoyo
    for (const tr of this.cur?.history || []) {
      g.strokeStyle = 'rgba(255,90,31,0.9)'; g.lineWidth = 1.6 * dpr; g.beginPath();
      tr.forEach((p, i) => { const q = fwd(p[0], p[1]); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.stroke();
    }
    const b = this.cur.ball;
    const bp = fwd(b[0], b[2]);
    // línea de apuntado
    const t = [b[0] + Math.sin(this.cur.aim) * this.aimCarry, b[2] + Math.cos(this.cur.aim) * this.aimCarry];
    const tp = fwd(t[0], t[1]);
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.setLineDash([3 * dpr, 3 * dpr]); g.lineWidth = 1.2 * dpr;
    g.beginPath(); g.moveTo(bp[0], bp[1]); g.lineTo(tp[0], tp[1]); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.arc(tp[0], tp[1], 4 * dpr, 0, 7); g.stroke();
    // bandera / dianas
    if (this.isRange) {
      this.hole.targets.forEach((tg, i) => { const p = fwd(tg.x, tg.d); g.fillStyle = i === this.target ? '#ff3b30' : 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(p[0], p[1], (i === this.target ? 3.5 : 2.2) * dpr, 0, 7); g.fill(); });
    } else {
      const pp = fwd(this.hole.pin.x, this.hole.pin.z);
      g.strokeStyle = '#fff'; g.lineWidth = 1.2 * dpr; g.beginPath(); g.moveTo(pp[0], pp[1]); g.lineTo(pp[0], pp[1] - 10 * dpr); g.stroke();
      g.fillStyle = '#ff3b30'; g.beginPath(); g.moveTo(pp[0], pp[1] - 10 * dpr); g.lineTo(pp[0] + 6 * dpr, pp[1] - 8 * dpr); g.lineTo(pp[0], pp[1] - 6 * dpr); g.fill();
    }
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1 * dpr;
    g.beginPath(); g.arc(bp[0], bp[1], 3 * dpr, 0, 7); g.fill(); g.stroke();
  }

  updateLabels() {
    if (!this.gs.hole || !this.cur) return;
    const W = this.hole.world;
    const pin = this.pinPos();
    const ph = W.height(pin.x, pin.z) + (this.isRange ? 7.5 : 2.6);
    const p = this.gs.project(pin.x, ph, pin.z);
    const show = !p.behind && !this.busy;
    this.pinLabel.style.display = show ? '' : 'none';
    if (show) { this.pinLabel.style.left = p.x + 'px'; this.pinLabel.style.top = p.y + 'px'; this.pinLabel.textContent = `${Units.d(this.distToPin(), this.isPutting() ? 1 : 0)} ${Units.dl()}`; }
    const a = this.gs.aimTarget;
    if (a && !this.busy && this.club !== 'PT') {
      const q = this.gs.project(a.x, a.y + 1.2 + this.aimCarry * 0.02, a.z);
      const overlap = Math.hypot(q.x - p.x, q.y - p.y) < 60;
      this.aimLabel.style.display = q.behind || overlap ? 'none' : '';
      this.aimLabel.style.left = q.x + 'px'; this.aimLabel.style.top = q.y + 'px';
      this.aimLabel.textContent = `${Units.d(this.aimCarry, 0)}`;
    } else this.aimLabel.style.display = 'none';
  }

  // ═════════════════ entrada de golpe ═════════════════
  // ── Green resuelto automáticamente (no se puede patear con la red) ──
  // 'gimme': un putt siempre · 'auto': putts realistas según distancia, con dada
  async autoPutt() {
    this.busy = true;
    this.gs.showAim(false);
    if (this.cam) this.cam.setPrompt('wait', '');
    const mode = Settings.data.puttMode;
    const W = this.hole.world, pin = this.pinPos();
    const d0 = this.distToPin();
    const sk = Settings.data.skill ?? 0.5;
    const gimme = Math.max(Settings.data.gimme || 0, 0.6);
    // probabilidad de embocar (estadística amateur ajustada por nivel)
    const pMake = (x) => clamp(1.02 * Math.exp(-0.3 * Math.max(0, x - 0.6)) * (0.86 + 0.22 * sk), 0.02, 0.99);
    const seq = [];
    let rem = d0;
    if (mode === 'gimme' || d0 <= gimme) seq.push({ from: rem, holed: true, given: true });
    else {
      for (let n = 0; n < 4; n++) {
        if (rem <= gimme) { seq.push({ from: rem, holed: true, given: true }); break; }
        if (Math.random() < pMake(rem) || n === 3) { seq.push({ from: rem, holed: true }); break; }
        const next = Math.max(0.25, rem * (0.06 + Math.random() * 0.13) * (1.35 - sk * 0.5));
        seq.push({ from: rem, holed: false, left: next });
        rem = next;
      }
    }
    this.gs.view('green', {});
    await new Promise((r) => setTimeout(r, 700));
    for (const p of seq) {
      if (p.given) {
        this.cur.strokes++; this.cur.putts++;
        this.banner('Dada', `${Units.d(p.from, 1)} ${Units.dl()}`, 1300);
        say('Dada');
        await new Promise((r) => setTimeout(r, 1300));
        break;
      }
      // animación del putt rodando por el green
      const b = this.cur.ball;
      const dx = pin.x - b[0], dz = pin.z - b[2], dl = Math.hypot(dx, dz) || 1;
      let end;
      if (p.holed) end = [pin.x, pin.z];
      else {
        // se queda corto o largo, con algo de desvío lateral
        const long = Math.random() < 0.62 ? 1 : -1;
        const lat = (Math.random() - 0.5) * 1.1;
        const ux = dx / dl, uz = dz / dl;
        end = [pin.x + (ux * long * 0.85 + -uz * lat * 0.6) * p.left, pin.z + (uz * long * 0.85 + ux * lat * 0.6) * p.left];
      }
      const res = this.syntheticPutt(b, end, p.holed);
      this.gs.placeGolfer(Math.atan2(end[0] - b[0], end[1] - b[2]), 'PT', this.player?.color, Settings.data.handed === 'L' ? 'L' : 'R');
      await this.gs.golferSwing({ putt: true, power: Math.min(1, p.from / 8 + 0.3) });
      sfxStrike('putter');
      let cupped = false;
      await this.gs.playShot(res, { cam: 'chase', onProgress: (t) => { if (p.holed && !cupped && t >= res.duration - 0.05) { cupped = true; sfxCup(); } } });
      this.cur.strokes++; this.cur.putts++;
      if (p.holed) break;
      this.cur.ball = [end[0], 0, end[1]];
      this.gs.placeBall(end[0], end[1]);
      this.gs.view('green', {});
      await new Promise((r) => setTimeout(r, 500));
    }
    const n = this.cur.putts;
    this.toastPutts = `${n} putt${n > 1 ? 's' : ''}`;
    this.finishHole(true);
  }
  // Recorrido de putt sintético con deceleración realista (para la animación)
  syntheticPutt(b, end, holed) {
    const W = this.hole.world;
    const L = Math.hypot(end[0] - b[0], end[1] - b[2]);
    const a = 0.58 * (10.5 / (Settings.data.stimp || 10));
    const v0 = Math.sqrt(2 * a * Math.max(L, 0.05)) * (holed ? 1.08 : 1);
    const T = holed ? (v0 - Math.sqrt(Math.max(0.01, v0 * v0 - 2 * a * L))) / a : v0 / a;
    const path = [];
    const N = Math.max(12, Math.round(T * 60));
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * T;
      const s = Math.min(L, v0 * t - 0.5 * a * t * t);
      const f = L > 0 ? s / L : 1;
      // ligera curva por la caída
      const bend = Math.sin(f * Math.PI) * L * 0.03 * (holed ? 1 : -1);
      const ux = (end[0] - b[0]) / (L || 1), uz = (end[1] - b[2]) / (L || 1);
      const x = b[0] + (end[0] - b[0]) * f - uz * bend, z = b[2] + (end[1] - b[2]) * f + ux * bend;
      path.push({ t, x, y: W.height(x, z) + 0.0213 - (holed && i === N ? 0.06 : 0), z });
    }
    const start = [b[0], W.height(b[0], b[2]) + 0.0213, b[2]];
    return { path, start, carryPos: start, carrySide: 0, hangTime: 0, duration: T, height: 0, water: true };
  }

  readyForShot() {
    if (!this.isRange && this.isPutting() && ['auto', 'gimme'].includes(Settings.data.puttMode)) { this.autoPutt(); return; }
    this.busy = false;
    this.targetPower = null;
    this.club = this.suggestClub();
    this.updateHUD();
    this.updateAim();
    this.updateInputMode();
    this.gs.showAim(true);
  }
  updateInputMode() {
    this.swingPad.remove();
    if (this.putPad) { this.putPad.remove(); this.putPad = null; }
    if (this.busy) return;
    if (this.source === 'manual') { this.swingPad.remove(); this.showManualButton(); return; }
    if (this.manualBtn) { this.manualBtn.remove(); this.manualBtn = null; }
    if (this.club === 'PT' && (this.source !== 'camera' || Settings.data.puttMode === 'screen')) { this.buildPutter(); return; }
    if (this.source === 'swing') this.root.append(this.swingPad);
    if (this.cam) this.cam.setPrompt(this.club === 'PT' ? 'putt' : 'shot', this.promptText());
  }
  promptText() {
    const c = Settings.clubs.find((x) => x.id === this.club);
    const d = Units.d(this.isRange ? this.distToPin() : this.playsLikeDist(), 0);
    return this.club === 'PT' ? `Putt de ${Units.d(this.distToPin(), 1)} ${Units.dl()}` : `${c?.name || this.club} · ${d} ${Units.dl()}`;
  }
  showManualButton() {
    if (this.manualBtn) return;
    this.manualBtn = h('button', { class: 'btn primary', style: 'position:absolute;z-index:5;right:calc(var(--sar) + 12px);bottom:calc(var(--sab) + 70px)', onclick: () => this.manualEntry() }, 'Introducir golpe');
    this.root.append(this.manualBtn);
  }

  bindSwing(pad) {
    let st = null;
    const trackH = () => pad.clientHeight - 36 - 64;
    pad.addEventListener('pointerdown', (e) => {
      if (this.busy) return;
      pad.setPointerCapture(e.pointerId);
      st = { y0: e.clientY, x0: e.clientX, maxDown: 0, bottomT: 0, bottomX: e.clientX, phase: 'back', t0: performance.now() };
      unlockAudio();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!st) return;
      const dy = e.clientY - st.y0;
      const H = trackH();
      if (st.phase === 'back') {
        if (dy >= st.maxDown) { st.maxDown = dy; st.bottomT = performance.now(); st.bottomX = e.clientX; }
        else if (st.maxDown - dy > 14) st.phase = 'down';
      }
      const pos = clamp(Math.max(0, st.phase === 'back' ? dy : dy), 0, H * 1.1);
      this.swingKnob.style.transform = `translate(${clamp(e.clientX - st.x0, -30, 30)}px, ${pos}px)`;
      const power = clamp(st.maxDown / H, 0, 1.12);
      this.swingFill.style.height = Math.min(100, power * 100) + '%';
      this.swingPct.textContent = `${Math.round(power * 100)}%`;
      // mostrar el carry esperado mientras se carga
      if (st.phase === 'back') {
        this.targetPower = clamp(power, 0.15, 1);
        this.updateAim();
        this.swingPct.textContent = `${Math.round(power * 100)}% · ${Units.d(this.carryFor(this.club, +this.targetPower.toFixed(2)), 0)}`;
      }
    });
    const end = (e) => {
      if (!st) return;
      const H = trackH();
      const dy = e.clientY - st.y0;
      const power = clamp(st.maxDown / H, 0, 1.12);
      const upDist = st.maxDown - dy;
      const dt = (performance.now() - st.bottomT) / 1000;
      this.swingKnob.style.transform = '';
      this.swingFill.style.height = '0';
      this.swingPct.textContent = '';
      const s = st; st = null;
      if (s.phase !== 'down' || power < 0.08 || upDist < H * 0.4) { this.targetPower = null; this.updateAim(); return; }
      // tempo ideal: subida en 0,10–0,30 s
      const tempo = dt < 0.08 ? 0.7 : dt < 0.32 ? 1 : clamp(1 - (dt - 0.32) * 1.5, 0.2, 1);
      const dev = clamp((e.clientX - s.bottomX) / 70, -1.4, 1.4);
      this.swingShot({ power: power > 1 ? power : Math.min(1, power / 0.97), tempo, dev });
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', () => { st = null; this.swingKnob.style.transform = ''; this.swingFill.style.height = '0'; });
  }

  buildPutter(cameraMode) {
    const need = this.distToPin();
    const W = this.hole.world, p = this.pinPos();
    const dz = W.height(p.x, p.z) - W.height(this.cur.ball[0], this.cur.ball[2]);
    // distancia "efectiva" sugerida (cuesta arriba se pega más)
    const eff = Math.max(0.3, need + dz * 4.5);
    const fill = h('div', { class: 'fill' });
    const knob = h('div', { class: 'knob', style: 'width:54px;height:54px;margin-left:-27px' });
    const pct = h('div', { class: 'pct num', style: 'top:-44px;font-size:14px' }, '');
    const maxD = clamp(Math.max(eff * 1.6, 4), 4, 40);
    const pad = h('div', { class: 'swingpad putter glass' }, h('div', { class: 'track' }, fill), knob, pct, h('div', { class: 'lbl' }, cameraMode ? 'O PUTT CON CÁMARA' : 'TIRA ↓ Y SUELTA'));
    pct.innerHTML = `<span class="muted" style="font-size:11px">Sugerido</span><br>${Units.d(eff, 1)} ${Units.dl()}`;
    let st = null;
    const H = () => pad.clientHeight - 64 - 18 - 54;
    pad.addEventListener('pointerdown', (e) => { if (this.busy) return; pad.setPointerCapture(e.pointerId); st = { y0: e.clientY, v: 0 }; unlockAudio(); });
    pad.addEventListener('pointermove', (e) => {
      if (!st) return;
      const dy = clamp(e.clientY - st.y0, 0, H());
      st.v = dy / H();
      knob.style.transform = `translateY(${dy}px)`;
      fill.style.height = st.v * 100 + '%';
      const d = st.v * maxD;
      pct.innerHTML = `<span class="muted" style="font-size:11px">Llano</span><br>${Units.d(d, 1)} ${Units.dl()}`;
      this.gs.setAim(this.cur.aim, Math.min(d, 30), this.cur.ball);
    });
    pad.addEventListener('pointerup', () => {
      if (!st) return;
      const v = st.v; st = null;
      knob.style.transform = ''; fill.style.height = '0';
      if (v < 0.02) return;
      this.puttShot(v * maxD);
    });
    this.putPad = pad;
    this.root.append(pad);
  }

  manualEntry() {
    const f = (lbl, val, unit) => { const i = h('input', { type: 'number', value: val, step: 'any', inputmode: 'decimal' }); return [h('div', { class: 'row' }, h('div', { class: 'lbl' }, lbl, h('small', {}, unit)), i), i]; };
    const [r1, bs] = f('Velocidad de bola', Units.s(this.club === 'PT' ? 2.5 : 45, 1), Units.sl());
    const [r2, vla] = f('Ángulo de salida', this.club === 'PT' ? 1 : 20, 'grados');
    const [r3, hla] = f('Dirección', 0, 'grados (+ derecha)');
    const [r4, spin] = f('Spin', this.club === 'PT' ? 0 : 7000, 'rpm');
    const [r5, axis] = f('Eje de spin', 0, 'grados (+ fade)');
    const close = modal(h('div', {}, h('h3', {}, 'Golpe manual'), h('p', { class: 'small muted' }, 'Introduce los datos de otro launch monitor o pruébalos a mano.'), h('div', { class: 'list' }, r1, r2, r3, r4, r5),
      h('button', { class: 'btn primary block mt', onclick: () => {
        close();
        const ball = { club: this.club, ballSpeed: Units.speedToMs(+bs.value), vla: +vla.value, hla: +hla.value, spin: +spin.value, spinAxis: +axis.value, estimated: false };
        ball.clubSpeed = ball.ballSpeed / 1.38; ball.smash = 1.38;
        this.executeShot(ball, 'manual');
      } }, 'Golpear')));
  }

  swingShot(g) {
    const club = Settings.clubs.find((c) => c.id === this.club);
    const handed = Settings.data.handed === 'L' ? -1 : 1;
    const ball = swingToImpact(club, { ...g, dev: g.dev * handed }, { skill: Settings.data.skill }, this.cur.lie);
    if (handed < 0) { ball.hla *= 1; }
    this.targetPower = null;
    this.executeShot(ball, 'swing');
  }
  puttShot(flatDist) {
    const speed = puttSpeedFor(flatDist, Settings.data.stimp);
    const ball = puttImpact(speed, 0, { skill: Settings.data.skill });
    this.executeShot(ball, 'swing');
  }
  // Lo que dice la voz al armar: el palo (elegido por el caddie según la distancia) y la distancia
  armSpeech() {
    if (this.isPutting && this.isPutting()) return '';
    const c = Settings.clubs.find((x) => x.id === this.club);
    let d = '';
    try { const pin = this.pinPos(); const b = this.cur.ball; d = `${Math.round(+Units.d(Math.hypot(b[0] - pin.x, b[2] - pin.z), 0))} ${Units.dist === 'yd' ? 'yardas' : 'metros'}`; } catch {}
    return [c?.name, d && !this.isRange ? 'a ' + d : ''].filter(Boolean).join(', ');
  }
  // Deduce el palo con el que se ha golpeado a partir del ángulo de salida y la velocidad
  guessClub(m) {
    if (this.isPutting()) return 'PT';
    if (!Settings.data.autoClub) return this.club;
    const bag = Settings.bagClubs.filter((c) => c.kind !== 'putter');
    const sugIdx = Math.max(0, bag.findIndex((c) => c.id === this.club));
    this._refs ||= {};
    let best = this.club, bestS = Infinity;
    bag.forEach((c, i) => {
      const ref = this._refs[c.id] ||= impactToBall(c, { ...stockImpact(c, 1), lie: 'fairway' });
      let sc = ((m.vla - ref.vla) / 2.6) ** 2;
      if (m.ballSpeed > ref.ballSpeed * 1.07) sc += ((m.ballSpeed - ref.ballSpeed * 1.07) / 1.5) ** 2; // demasiado rápido para ese palo
      sc += Math.abs(i - sugIdx) * 0.35; // preferencia por el palo sugerido
      if (sc < bestS) { bestS = sc; best = c.id; }
    });
    return best;
  }
  onCameraMeasure(m) {
    if (this.busy) return;
    if (this.isPutting() && Settings.data.puttMode === 'screen') { toast('Putt en pantalla: usa el pad de la derecha', 2000); return; }
    const guessed = this.guessClub(m);
    if (guessed !== this.club) { this.club = guessed; this.updateClubLabel(); }
    const club = Settings.clubs.find((c) => c.id === this.club);
    const dirOn = Settings.data.dirMode === 'camera';
    let ball;
    if (this.club === 'PT') {
      ball = { club: 'PT', ballSpeed: m.ballSpeed, vla: 0.5, hla: dirOn ? clamp(m.hla || 0, -4, 4) : 0, spin: 0, spinAxis: 0, clubSpeed: m.ballSpeed / 1.55, smash: 1.55, estimated: true };
    } else {
      m = { ...m, hla: dirOn ? m.hla || 0 : 0 };
      ball = estimateFromMeasurement(club, m);
      const lie = SURF[this.cur.lie] || SURF.fairway;
      ball.ballSpeed *= lie.spd ?? 1;
      ball.spin *= lie.spin ?? 1;
    }
    this.executeShot(ball, 'camera');
  }

  // ═════════════════ ejecución ═════════════════
  async executeShot(ball, source) {
    if (this.busy) return;
    this.busy = true;
    this.updateInputMode();
    if (this.cam) this.cam.setPrompt('wait', 'Bola en juego…');
    this.gs.showAim(false);
    if (this.slopesOn) this.toggleSlopes();
    const start = this.cur.ball.slice();
    const res = simulateShot(ball, this.env, this.hole.world, start, this.cur.aim, { stimp: Settings.data.stimp });
    this.lastRes = res;
    const isPutt = ball.club === 'PT';
    // el golfista hace el swing; la bola sale en el impacto
    this.gs.placeGolfer(this.cur.aim, ball.club, this.player?.color || '#ff5a1f', Settings.data.handed === 'L' ? 'L' : 'R');
    const power = isPutt ? Math.min(1, ball.ballSpeed / 5) : clamp((ball.clubSpeed || ball.ballSpeed / 1.35) / ((Settings.clubs.find((c) => c.id === ball.club)?.cs || 90) * 0.44704), 0.3, 1.1);
    await this.gs.golferSwing({ fast: source === 'camera', power, putt: isPutt });
    sfxStrike(isPutt ? 'putter' : ['HY', 'DR', '3W', '5W'].includes(ball.club) ? 'wood' : 'iron', ball.mishit ? 0.6 : 1);
    if (ball.mishit) toast(ball.mishit === 'Top' ? 'Topada…' : 'Golpe pesado', 1600);
    // eventos de sonido
    let landed = false, cupped = false, treeSnd = false;
    const holedT = res.holed ? res.path[res.path.length - 1].t : Infinity;
    const treeEv = res.path.find((p) => p.ev === 'tree');
    this.skip = false;
    const pinP = this.pinPos();
    const nearGreen = !this.isRange && !isPutt && Math.hypot(res.carryPos[0] - pinP.x, res.carryPos[2] - pinP.z) < 38 && Math.hypot(start[0] - pinP.x, start[2] - pinP.z) > 45;
    const cm = Settings.data.camMode;
    const camChoice = this.isRange ? 'tee' : cm === 'auto' ? (nearGreen ? 'greencam' : 'chase') : cm;
    this.lastShotInfo = { res, start, cam: camChoice };
    const p = this.gs.playShot(res, {
      cam: camChoice,
      color: 0xff5a1f,
      onProgress: (t) => {
        if (this.skip && this.gs.anim) { this.gs.anim.t += 0.06; }
        if (!landed && t >= res.hangTime && !isPutt) { landed = true; sfxLand(res.water ? 'water' : this.hole.world.surface(res.carryPos[0], res.carryPos[2])); }
        if (!treeSnd && treeEv && t >= treeEv.t) { treeSnd = true; sfxTree(); }
        if (!cupped && t >= holedT) { cupped = true; sfxCup(); }
      },
    });
    await p;
    this.cur.strokes++;
    if (isPutt) this.cur.putts++;
    const traj = res.path.map((q) => [q.x, q.z]);
    this.cur.history.push(traj.filter((_, i) => i % 4 === 0).concat([traj[traj.length - 1]]));
    // datos del golpe
    const shot = { ...ball, carry: res.carry, total: res.total, carrySide: res.carrySide, totalSide: res.totalSide, curve: res.curve, height: res.height, landAngle: res.landAngle, hangTime: res.hangTime };
    const pin = this.pinPos();
    shot.toPin = Math.hypot(res.finalPos[0] - pin.x, res.finalPos[2] - pin.z);
    if (this.isRange) return this.afterRangeShot(shot, res, source);
    this.showShotPanel(shot, isPutt);
    await this.resolveOutcome(res, start, shot);
  }

  // Repetición del último golpe con otra cámara
  async replay() {
    if (this.busy || !this.lastShotInfo) return;
    this.busy = true;
    this.updateInputMode();
    if (this.cam) this.cam.setPrompt('wait', '');
    const { res, cam } = this.lastShotInfo;
    const alt = cam === 'greencam' ? 'tv' : 'greencam';
    this.gs.showAim(false);
    const b0 = this.gs.ball.position.clone();
    this.gs.view('address', { instant: true });
    this.banner('Repetición', '', 1200);
    await this.gs.playShot(res, { cam: alt, color: 0xffd23a, speed: 0.75 });
    this.gs.ball.position.copy(b0);
    this.gs.placeBall(this.cur.ball[0], this.cur.ball[2]);
    this.busy = false;
    this.readyForShot();
  }

  showShotPanel(shot, isPutt) {
    const c = Settings.clubs.find((x) => x.id === shot.club);
    this.shotPanel.innerHTML = '';
    let keys = isPutt ? ['ballSpeed', 'hla', 'total', 'toPin'] : this.isRange ? RANGE_TILES : SIM_TILES;
    // golpe normal: el CARRY en grande, como en un launch monitor de estudio
    const heroBlock = !isPutt && shot.carry != null ? h('div', { class: 'sp-hero' },
      h('div', { class: 'sp-carry' }, h('span', { class: 'k' }, 'Carry'), h('div', { class: 'v' }, Units.d(shot.carry, 1), h('small', {}, Units.dl()))),
      h('div', { class: 'sp-total' }, h('span', { class: 'k' }, 'Total'), h('div', { class: 'v' }, Units.d(shot.total, 1), h('small', {}, Units.dl())))) : null;
    if (heroBlock) keys = keys.filter((k) => k !== 'carry' && k !== 'total');
    this.shotPanel.append(
      h('div', { class: 'head' }, h('b', {}, c?.name || shot.club), shot.mishit ? h('span', { class: 'chip', style: 'color:#ff4d4f' }, shot.mishit) : null, h('span', {}, shot.estimated ? 'Cámara · spin estimado' : 'Simulado'),
        !this.isRange && !isPutt ? h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); this.shotPanel.classList.add('hide'); this.replay(); } }, '▶ Repetición') : null),
      h('div', { class: 'sp-body' }, heroBlock, tiles(keys, shot)),
    );
    this.shotPanel.classList.remove('hide');
    countUp(this.shotPanel);
    clearTimeout(this._spT);
    this._spT = setTimeout(() => this.shotPanel.classList.add('hide'), isPutt ? 3500 : 6000);
  }

  async resolveOutcome(res, start, shot) {
    const W = this.hole.world;
    const final = res.finalPos;
    const surf = res.finalSurf;
    const par = this.hole.par;
    this.cur.prevLie = this.cur.lie;
    if (this.game === 'ctp') return this.finishCtp(res);
    if (res.holed) return this.finishHole(true);
    let msg = null;
    if (res.water) {
      // dropping: último punto seco del vuelo, retrocediendo hacia el golpe anterior
      this.cur.strokes++;
      // punto por donde cruzó por última vez el margen del agua (último punto seco del recorrido)
      const path = res.path;
      let iw = path.length - 1;
      while (iw > 0 && W.surface(path[iw].x, path[iw].z) === 'water') iw--;
      // retroceder ~2 m por el recorrido hacia donde venía la bola
      let k = iw, acc = 0;
      while (k > 0 && acc < 2) { acc += Math.hypot(path[k].x - path[k - 1].x, path[k].z - path[k - 1].z); k--; }
      let drop = [path[k].x, 0, path[k].z];
      if (W.surface(drop[0], drop[2]) === 'water' || iw <= 0) drop = start.slice();
      this.cur.prev = start;
      this.cur.ball = drop;
      this.cur.lie = W.surface(drop[0], drop[2]);
      msg = 'Agua · +1 golpe de penalidad';
    } else if (surf === 'ob') {
      this.cur.strokes++;
      this.cur.ball = start;
      this.cur.lie = this.cur.lie;
      msg = 'Fuera de límites · golpe y distancia';
    } else {
      this.cur.prev = start;
      this.cur.ball = [final[0], 0, final[2]];
      this.cur.lie = surf;
      if (surf === 'green' && this.cur.onGreenIn == null) this.cur.onGreenIn = this.cur.strokes;
    }
    if (msg) { toast(msg, 2400); say(msg.split('·')[0]); }
    // gimme
    const d = this.distToPin();
    if (!res.water && surf === 'green' && d <= (Settings.data.gimme || 0)) {
      this.cur.strokes++;
      this.cur.putts++;
      toast('Dada ✓', 1400);
      return this.finishHole(false, true);
    }
    // máximo: doble par
    if (this.cur.strokes >= par * 2 + 1) { toast('Máximo de golpes: recoges la bola', 2000); this.cur.strokes = par * 2 + 1; return this.finishHole(false); }
    await new Promise((r) => setTimeout(r, 900));
    await this.nextTurn();
    // comentario
    if (!msg) {
      const um = Units.dist === 'yd' ? 'yardas' : 'metros';
      const lieTxt = { green: 'En green', fringe: 'Antegreen', bunker: 'Búnker', rough: 'Rough', deep: 'Rough alto', first: 'Primer corte', fairway: 'Calle', waste: 'Arena', ob: '' }[surf] || '';
      if (this.source === 'camera') {
        const c = Settings.clubs.find((x) => x.id === this.club);
        const dd = this.isPutting() ? `${Units.d(d, 1).replace('.', ',')} ${um}` : `${Math.round(+Units.d(d, 0))} ${um}`;
        say(`${shot.club === 'PT' ? '' : `Carry ${Math.round(+Units.d(shot.carry, 0))}. `}${lieTxt}. Quedan ${dd}. ${this.isPutting() ? 'Putt' : c?.name || ''}.`);
      } else if (surf === 'green' && shot.club !== 'PT') say(`En green. A ${Units.d(d, 0)} ${um}`);
      else if (surf === 'bunker') say('Búnker');
    }
  }

  async finishHole(holed, gimme) {
    const n = this.hole.number, par = this.hole.par, s = this.cur.strokes;
    const P = this.player;
    P.scores[n] = s;
    P.putts[n] = this.cur.putts;
    P.gir[n] = this.cur.onGreenIn != null && this.cur.onGreenIn <= par - 2;
    this.cur.done = true;
    Rounds.save(this.round);
    if (s === 1) { Records.addAce({ course: this.layout.name, hole: n, club: this.club, player: P.name, ts: Date.now(), dist: Math.round(this.hole.yards) }); celebrate(this.root, 2); }
    else if (s - par <= -1 && (holed || gimme)) celebrate(this.root, 0.7);
    Records.bump(s - par <= -2 ? 'eagles' : s - par === -1 ? 'birdies' : s - par === 0 ? 'pars' : 'others');
    const diff = s - par;
    const name = s === 1 ? '¡HOYO EN UNO!' : NAMES[diff] || `+${diff}`;
    if (holed || gimme) {
      if (diff <= -1) sfxCheer(s === 1 ? 2 : 1.2);
      else if (holed) sfxCheer(0.4);
    }
    say(s === 1 ? '¡Hoyo en uno!' : name.replace(/[¡!]/g, ''));
    this.banner(name, `${this.players.length > 1 ? P.name + ' · ' : ''}${s} golpe${s > 1 ? 's' : ''} · Total ${this.fmtToPar(this.scoreToPar())}`, 3000, this.players.length > 1 ? P.color : null);
    await new Promise((r) => setTimeout(r, 3200));
    await this.nextTurn();
  }

  // Más cerca de bandera: un golpe por jugador y hoyo
  async finishCtp(res) {
    const n = this.hole.number, P = this.player;
    const pin = this.pinPos();
    let d = res.holed ? 0 : Math.hypot(res.finalPos[0] - pin.x, res.finalPos[2] - pin.z);
    if (res.water || res.finalSurf === 'ob') d = Infinity;
    P.ctp[n] = d;
    this.cur.done = true;
    this.cur.ball = [res.finalPos[0], 0, res.finalPos[2]];
    Rounds.save(this.round);
    if (d === 0) { Records.addAce({ course: this.layout.name, hole: n, club: this.club, player: P.name, ts: Date.now(), dist: Math.round(this.hole.yards) }); celebrate(this.root, 2); sfxCheer(2); }
    const txt = d === 0 ? '¡HOYO EN UNO!' : d === Infinity ? 'Fuera' : `A ${Units.d(d, d < 10 ? 1 : 0)} ${Units.dl()}`;
    const others = this.players.filter((p) => p !== P && p.ctp[n] != null && p.ctp[n] < Infinity).map((p) => p.ctp[n]);
    const leading = d < Infinity && others.every((o) => d <= o);
    this.banner(txt, `${P.name}${leading && this.players.length > 1 ? ' · ¡lidera el hoyo!' : ''}`, 2600, P.color);
    say(d === Infinity ? 'Fuera' : d === 0 ? '¡Hoyo en uno!' : `${Units.d(d, 1).replace('.', ',')} ${Units.dist === 'yd' ? 'yardas' : 'metros'}`);
    if (d < 3 && d > 0) sfxCheer(0.5);
    await new Promise((r) => setTimeout(r, 2800));
    await this.nextTurn();
  }
  fmtToPar(v) { return v === 0 ? 'E' : v > 0 ? '+' + v : String(v); }

  finishRound() {
    this.round.done = true;
    this.round.endTs = Date.now();
    Rounds.save(this.round);
    if (this.game === 'ctp') return this.finishCtpRound();
    // récords de cada jugador
    for (const P of this.players) {
      const st = Object.values(P.scores).reduce((a, b) => a + b, 0);
      if (Object.keys(P.scores).length === this.round.holes.length) Records.best(this.layout.id, this.round.holes.length, st, P.name);
    }
    if (this.players.length > 1) return this.finishMultiRound();
    const strokes = Object.values(this.round.scores).reduce((a, b) => a + b, 0);
    const par = this.round.holes.reduce((a, n) => a + this.layout.holes[n - 1].par, 0);
    const putts = Object.values(this.round.putts).reduce((a, b) => a + b, 0);
    const gir = Object.values(this.round.gir).filter(Boolean).length;
    const content = h('div', {},
      h('h3', {}, 'Ronda terminada'),
      h('div', { class: 'tiles', style: 'grid-template-columns:repeat(4,1fr)' },
        ...[['Golpes', strokes], ['Al par', this.fmtToPar(strokes - par)], ['Putts', putts], ['Greens', `${gir}/${this.round.holes.length}`]].map(([k, v]) => h('div', { class: 'tile hl' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)))),
      h('div', { class: 'mt sc-scroll' }, this.scorecardTable()),
      h('div', { class: 'flex mt' },
        h('button', { class: 'btn flex1', onclick: () => { close(); this.unmount(); this.nav('home'); } }, 'Inicio'),
        h('button', { class: 'btn primary flex1', onclick: () => { close(); this.unmount(); this.nav('play', this.opts); } }, 'Jugar otra')),
    );
    const close = modal(content, { dismiss: false });
  }

  leaderboard(rows) {
    return h('div', { class: 'list mt' }, ...rows.map((r, i) => h('div', { class: 'row' },
      h('div', { class: 'num', style: `font-size:22px;font-weight:900;width:26px;color:${i === 0 ? '#ffb020' : '#9aa6a2'}` }, i + 1),
      h('div', { class: 'lbl' }, h('b', { style: `color:${r.color}` }, r.name), h('small', {}, r.sub)),
      h('div', { class: 'num', style: 'font-size:22px;font-weight:800' }, r.main))));
  }
  finishMultiRound() {
    const par = this.round.holes.length * 3;
    const rows = this.players.map((P) => { const st = Object.values(P.scores).reduce((a, b) => a + b, 0); return { name: P.name, color: P.color, st, main: `${st}`, sub: `${this.fmtToPar(st - par)} · ${Object.values(P.putts).reduce((a, b) => a + b, 0)} putts` }; }).sort((a, b) => a.st - b.st);
    celebrate(this.root, 1);
    say(`Gana ${rows[0].name}`);
    const close = modal(h('div', {}, h('h3', {}, `🏆 Gana ${rows[0].name}`), this.leaderboard(rows), h('div', { class: 'mt sc-scroll' }, this.scorecardTable()),
      h('div', { class: 'flex mt' },
        h('button', { class: 'btn flex1', onclick: () => { close(); this.unmount(); this.nav('home'); } }, 'Inicio'),
        h('button', { class: 'btn primary flex1', onclick: () => { close(); this.unmount(); this.nav('play', this.opts); } }, 'Revancha'))), { dismiss: false });
  }
  finishCtpRound() {
    const rows = this.players.map((P, i) => {
      const ds = Object.values(P.ctp).filter((d) => d < Infinity);
      const avg = ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : Infinity;
      return { name: P.name, color: P.color, pts: this.ctpPoints(i), avg, main: `${this.ctpPoints(i)} pts`, sub: `media ${avg < Infinity ? Units.d(avg, 1) + ' ' + Units.dl() : '—'} · ${ds.length}/${this.round.holes.length} en juego` };
    }).sort((a, b) => b.pts - a.pts || a.avg - b.avg);
    celebrate(this.root, 1);
    say(`Gana ${rows[0].name}`);
    const close = modal(h('div', {}, h('h3', {}, this.players.length > 1 ? `🏆 Gana ${rows[0].name}` : 'Más cerca de bandera'), this.leaderboard(rows), h('div', { class: 'mt sc-scroll' }, this.scorecardTable()),
      h('div', { class: 'flex mt' },
        h('button', { class: 'btn flex1', onclick: () => { close(); this.unmount(); this.nav('home'); } }, 'Inicio'),
        h('button', { class: 'btn primary flex1', onclick: () => { close(); this.unmount(); this.nav('play', this.opts); } }, 'Otra vez'))), { dismiss: false });
  }

  banner(t, s, ms = 2500, color) {
    const b = h('div', { class: 'banner' }, h('div', { class: 't', style: color ? `color:${color}` : '' }, t), h('div', { class: 's' }, s || ''));
    this.root.append(b);
    setTimeout(() => b.remove(), ms);
  }

  // ═════════════════ campo de prácticas ═════════════════
  afterRangeShot(shot, res, source) {
    shot.club = shot.club || this.club;
    const t = this.hole.targets[this.target];
    shot.toPin = Math.hypot(res.finalPos[0] - t.x, res.finalPos[2] - t.d);
    shot.traj = compactTrajectory(res, 0);
    shot.ts = Date.now(); shot.id = newId(); shot.session = this.session; shot.source = 'range-' + source;
    this.rangeShots.push(shot);
    Shots.add(shot);
    this.showShotPanel(shot, false);
    const c = Settings.clubs.find((x) => x.id === shot.club);
    say(`${c?.name || ''}. Carry ${Math.round(+Units.d(shot.carry, 0))}.`);
    setTimeout(() => {
      this.cur.ball = [0, 0, 0];
      this.gs.placeBall(0, 0);
      this.cur.history = [];
      this.readyForShot();
      this.club = shot.club;
      this.updateClubLabel();
      this.updateAim();
    }, 1400);
  }
  showRangeSession() {
    const shots = this.rangeShots;
    const c1 = h('canvas', { class: 'chart' }), c2 = h('canvas', { class: 'chart', style: 'height:250px' });
    const by = {};
    for (const s of shots) (by[s.club] ||= []).push(s);
    modal(h('div', {}, h('h3', {}, `Sesión de prácticas · ${shots.length} golpes`),
      shots.length ? h('div', {}, c1, h('div', { class: 'mt' }), c2,
        h('div', { class: 'list mt' }, h('table', { class: 'dtable' }, h('tr', {}, h('th', {}, 'Palo'), h('th', {}, 'N'), h('th', {}, 'Carry'), h('th', {}, 'Total'), h('th', {}, 'Lateral'), h('th', {}, 'Altura')),
          ...Object.entries(by).map(([k, a]) => h('tr', {}, h('td', {}, k), h('td', {}, a.length), h('td', {}, Units.d(mean(a.map((s) => s.carry)))), h('td', {}, Units.d(mean(a.map((s) => s.total)))), h('td', {}, Units.d(mean(a.map((s) => Math.abs(s.totalSide))))), h('td', {}, Units.d(mean(a.map((s) => s.height))))))))) : h('div', { class: 'empty' }, 'Todavía no has golpeado.')));
    requestAnimationFrame(() => { if (shots.length) { drawSide(c1, shots, { colorBy: 'club' }); drawTop(c2, shots, { colorBy: 'club' }); } });
  }

  // ═════════════════ tarjeta ═════════════════
  scorecardTable() {
    const holes = this.round.holes;
    const t = h('table', { class: 'scorecard' });
    const chunks = [];
    for (let i = 0; i < holes.length; i += 9) chunks.push(holes.slice(i, i + 9));
    for (const ch of chunks) {
      t.append(h('tr', {}, h('th', { class: 'l' }, 'Hoyo'), ...ch.map((n) => h('th', {}, n)), h('th', {}, 'Tot')));
      t.append(h('tr', {}, h('td', { class: 'l muted' }, 'Metros'), ...ch.map((n) => h('td', { class: 'muted' }, Math.round(this.layout.holes[n - 1].length * TEES[this.round.tee].scale))), h('td', {}, '')));
      t.append(h('tr', {}, h('td', { class: 'l muted' }, 'Par'), ...ch.map((n) => h('td', { class: 'muted' }, this.layout.holes[n - 1].par)), h('td', { class: 'muted' }, ch.reduce((a, n) => a + this.layout.holes[n - 1].par, 0))));
      for (const P of this.players) {
        const nm = this.players.length > 1 ? P.name : 'Golpes';
        if (this.game === 'ctp') {
          t.append(h('tr', {}, h('td', { class: 'l', style: `color:${P.color}` }, nm), ...ch.map((n) => {
            const d = P.ctp[n];
            if (d == null) return h('td', {}, '·');
            const best = Math.min(...this.players.map((q) => q.ctp[n] ?? Infinity));
            return h('td', { style: d === best && d < Infinity ? 'color:#ffb020;font-weight:800' : '' }, d === Infinity ? '✕' : d === 0 ? '🎯' : Units.d(d, d < 10 ? 1 : 0));
          }), h('td', {}, h('b', {}, this.ctpPoints(this.players.indexOf(P))))));
          continue;
        }
        t.append(h('tr', {}, h('td', { class: 'l', style: this.players.length > 1 ? `color:${P.color}` : '' }, nm), ...ch.map((n) => {
          const s = P.scores[n];
          if (s == null) return h('td', {}, '·');
          const d = s - this.layout.holes[n - 1].par;
          const cls = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 1 ? 'bogey' : d >= 2 ? 'double' : '';
          return h('td', {}, h('span', { class: 'sc ' + cls }, s));
        }), h('td', {}, h('b', {}, ch.reduce((a, n) => a + (P.scores[n] || 0), 0) || ''))));
        if (this.players.length === 1) t.append(h('tr', {}, h('td', { class: 'l muted' }, 'Putts'), ...ch.map((n) => h('td', { class: 'muted' }, P.putts[n] ?? '')), h('td', {}, '')));
      }
    }
    return t;
  }
  showScorecard() {
    modal(h('div', {}, h('h3', {}, `${this.layout.name} · Barras ${TEES[this.round.tee].label}`), h('div', { class: 'sc-scroll' }, this.scorecardTable())));
  }

  showMenu() {
    const items = [];
    if (!this.isRange && Settings.data.mulligans && this.lastRes && this.cur.strokes > 0 && this.cur.prev) {
      items.push(['Mulligan (repetir golpe)', () => this.mulligan()]);
    }
    items.push(['Cómo usar', () => {
      const ov = h('div', { class: 'screen active', style: 'z-index:55;background:var(--bg)' });
      document.body.append(ov);
      renderGuide(ov, (dest) => { ov.remove(); if (dest === 'setup' && this.cam) this.cam.openCalib(); }, 'close');
    }]);
    items.push(['Cambiar entrada de golpe', () => this.chooseSource()]);
    if (this.source === 'camera') items.push(['Calibrar cámara', () => this.cam?.openCalib()]);
    const CM = { auto: 'Automática (TV en el green)', chase: 'Seguimiento', tv: 'TV lateral' };
    items.push(['Cámara: ' + (CM[Settings.data.camMode] || CM.auto), () => { const ks = Object.keys(CM); Settings.set('camMode', ks[(ks.indexOf(Settings.data.camMode) + 1) % ks.length]); toast('Cámara: ' + CM[Settings.data.camMode]); }]);
    if (!this.isRange && this.lastShotInfo) items.push(['Repetición del último golpe', () => this.replay()]);
    if (this.cam) items.push(['Ver última lectura de la cámara', () => this.cam.showLastRead()]);
    if (!this.isRange && this.game !== 'ctp') items.push([this.players.length > 1 ? `Recoger bola (${this.player.name})` : 'Saltar al siguiente hoyo', () => { this.cur.strokes = Math.max(this.cur.strokes, this.hole.par * 2 + 1); this.finishHole(false); }]);
    items.push(['Salir', () => { this.unmount(); this.nav('home'); }]);
    const close = modal(h('div', {}, h('h3', {}, 'Menú'), h('div', { class: 'list' }, ...items.map(([t, fn]) => h('button', { class: 'row', style: 'width:100%;text-align:left', onclick: () => { close(); fn(); } }, h('div', { class: 'lbl' }, t))))));
  }
  mulligan() {
    if (this.busy) return;
    this.cur.strokes--;
    this.cur.ball = this.cur.prev.slice();
    this.cur.history.pop();
    this.cur.lie = this.cur.prevLie || this.hole.world.surface(this.cur.ball[0], this.cur.ball[2]);
    if (this.cur.strokes === 0) this.cur.lie = 'tee';
    this.gs.placeBall(this.cur.ball[0], this.cur.ball[2]);
    this.cur.aim = this.angleToPin();
    this.readyForShot();
    toast('Mulligan', 1200);
  }
  chooseSource() {
    const close = modal(h('div', {}, h('h3', {}, 'Entrada de golpe'),
      h('div', { class: 'list' },
        ...[['swing', 'Swing virtual', 'Gesto en pantalla: tira hacia abajo y lanza hacia arriba'], ['camera', 'Cámara (launch monitor)', 'Golpeas una bola real delante del iPhone'], ['manual', 'Manual', 'Introduces los datos de golpe']].map(([k, t, s]) =>
          h('button', { class: 'row', style: 'width:100%;text-align:left', onclick: () => {
            close();
            this.source = k; Settings.set('shotSource', k);
            if (k === 'camera' && !this.cam) { this.cam = new CameraSource(this.root, (m) => this.onCameraMeasure(m)); this.cam.armInfo = () => this.armSpeech(); this.cam.onQueued = () => { this.skip = true; }; this.cam.start().then(() => this.cam.openCalib(true)); }
            if (k !== 'camera' && this.cam) { this.cam.stop(); this.cam = null; }
            if (this.manualBtn && k !== 'manual') { this.manualBtn.remove(); this.manualBtn = null; }
            this.updateInputMode();
          } }, h('div', { class: 'lbl' }, t, h('small', {}, s)), this.source === k ? h('span', { class: 'chip', style: 'color:#3ddc84' }, 'Activo') : null)))));
  }
}

export { seg };
void DEG;
