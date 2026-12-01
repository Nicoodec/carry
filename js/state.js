// ─────────────────────────────────────────────────────────────
//  CARRY · Estado persistente: ajustes, golpes, rondas
// ─────────────────────────────────────────────────────────────
import { Store, Units } from './util.js';
import { playerClubs, gappingTable, CLUB_IDS } from './clubs.js';

const DEFAULTS = {
  playerName: 'Jugador',
  distUnit: 'm',
  speedUnit: 'kmh',
  handed: 'R',
  driverMph: 95, // velocidad de palo con driver (mph)
  skill: 0.5, // 0 principiante · 1 tour
  bag: CLUB_IDS.filter((c) => !['DR', '3W', '5W'].includes(c)), // campo par 3: sin driver ni maderas
  voice: true,
  voiceEngine: 'rec', // rec (voz grabada: suena siempre, también en silencio) | ios (voz del iPhone)
  sound: true,
  // cámara
  lens: 'ultra',
  deviceId: null,
  fps: 60,
  targetDir: 'right',
  workW: 960,
  estimateHLA: false,
  // juego
  tee: 'yellow',
  stimp: 10,
  gimme: 1.5,
  windMode: 'auto', // calm | auto | strong
  camMode: 'auto', // auto | chase | tv
  shotSource: 'camera', // camera (bola real) | swing | manual
  simLens: 'front', // cámara para jugar: front (ves la pantalla) | ultra (trasera 0,5×)
  autoClub: false, // deducir el palo por el ángulo de salida (experimental). Por defecto: el caddie elige por distancia
  armMode: 'auto', // auto (bola quieta 1 s) | off (siempre)
  recordShots: true, // guardar los fotogramas de cada golpe para revisarlos
  puttMode: 'auto', // auto (putts realistas + dada) | gimme (siempre 1 putt) | screen | camera
  dirMode: 'straight', // straight | camera (dirección estimada, experimental)
  mulligans: true,
  firmness: 1.0,
  tempC: 21,
  flyover: true,
};

const _loaded = { ...DEFAULTS, ...Store.get('settings', {}) };
// v2: el palo automático por ángulo fallaba (todo "híbrido"): ahora lo elige el caddie por distancia
if ((_loaded.sv || 1) < 2) { _loaded.autoClub = false; _loaded.sv = 2; }
// v3: el armado con la mano se quita (no era fiable): automático con la bola quieta
if (_loaded.sv < 3) { if (!_loaded.armMode || _loaded.armMode === 'hand') _loaded.armMode = 'auto'; _loaded.sv = 3; }
export const Settings = {
  data: _loaded,
  save() { Store.set('settings', this.data); Units.setFrom(this.data); this._clubs = null; this._gap = null; },
  set(k, v) { this.data[k] = v; this.save(); },
  get clubs() {
    if (!this._clubs) this._clubs = playerClubs({ driverMph: this.data.driverMph, skill: this.data.skill, bag: this.data.bag });
    return this._clubs;
  },
  get bagClubs() { return this.clubs.filter((c) => this.data.bag.includes(c.id)); },
  gapping(env) {
    const key = JSON.stringify([this.data.driverMph, this.data.skill, env?.rho?.toFixed?.(3)]);
    if (!this._gap || this._gapKey !== key) { this._gap = gappingTable(this.clubs, env || {}); this._gapKey = key; }
    return this._gap;
  },
  reset() { this.data = { ...DEFAULTS }; this.save(); },
};
Units.setFrom(Settings.data);

// Golpes del launch monitor / campo de prácticas
export const Shots = {
  all() { return Store.get('shots', []); },
  add(s) {
    const a = this.all();
    a.push(s);
    // límite razonable para localStorage
    while (a.length > 3000) a.shift();
    Store.set('shots', a);
  },
  remove(id) { Store.set('shots', this.all().filter((s) => s.id !== id)); },
  clear() { Store.set('shots', []); },
  session(sid) { return this.all().filter((s) => s.session === sid); },
};

export const Rounds = {
  all() { return Store.get('rounds', []); },
  save(r) {
    const a = this.all();
    const i = a.findIndex((x) => x.id === r.id);
    if (i >= 0) a[i] = r; else a.push(r);
    while (a.length > 200) a.shift();
    Store.set('rounds', a);
  },
  remove(id) { Store.set('rounds', this.all().filter((r) => r.id !== id)); },
};

// Récords: hoyos en uno, mejores vueltas por campo y contadores
export const Records = {
  get() { return { aces: [], best: {}, counts: {}, ...Store.get('records', {}) }; },
  save(r) { Store.set('records', r); },
  addAce(a) { const r = this.get(); r.aces.push(a); this.save(r); },
  best(courseId, holes, strokes, player) {
    const r = this.get(); const k = courseId + ':' + holes;
    if (!r.best[k] || strokes < r.best[k].strokes) { r.best[k] = { strokes, player, ts: Date.now(), holes }; this.save(r); return true; }
    return false;
  },
  bump(key) { const r = this.get(); r.counts[key] = (r.counts[key] || 0) + 1; this.save(r); },
};

export function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
