// ─────────────────────────────────────────────────────────────
//  CARRY · De medición de cámara → golpe completo
// ─────────────────────────────────────────────────────────────
import { clubById, estimateFromMeasurement } from './clubs.js';
import { simulateShot, flatWorld, airDensity, GROUND } from './physics.js';
import { compactTrajectory } from './charts.js';
import { Settings, newId } from './state.js';

export function envFromSettings(extra = {}) {
  const tempC = Settings.data.tempC ?? 20;
  const altitude = extra.altitude ?? 0;
  return { tempC, altitude, humidity: 55, rho: airDensity(tempC, altitude, 55), windSpeed: 0, windDir: 0, ...extra };
}

// Golpe del LM / prácticas en llano
export function shotFromMeasurement(m, clubId, opts = {}) {
  const club = Settings.clubs.find((c) => c.id === clubId) || clubById(clubId);
  let ball;
  if (clubId === 'PT') {
    ball = { club: 'PT', ballSpeed: m.ballSpeed, vla: Math.min(m.vla, 3), hla: m.hla || 0, spin: 0, spinAxis: 0, clubSpeed: m.ballSpeed / 1.55, smash: 1.55, estimated: true };
  } else {
    ball = estimateFromMeasurement(club, m);
  }
  ball.hlaMeasured = !!m.hlaMeasured;
  return finishShot(ball, opts);
}

export function finishShot(ball, opts = {}) {
  GROUND.firmness = Settings.data.firmness || 1;
  const env = opts.env || envFromSettings();
  const world = opts.world || flatWorld('fairway');
  const res = simulateShot(ball, env, world, opts.start || [0, 0, 0], opts.aim || 0, { stimp: Settings.data.stimp });
  return {
    id: newId(),
    ts: Date.now(),
    session: opts.session,
    source: opts.source || 'camera',
    ...ball,
    carry: res.carry, total: res.total, carrySide: res.carrySide, totalSide: res.totalSide,
    curve: res.curve, height: res.height, landAngle: res.landAngle, hangTime: res.hangTime,
    confidence: ball.confidence,
    traj: compactTrajectory(res, opts.aim || 0),
    _res: res,
  };
}

export function storableShot(s) {
  const o = { ...s };
  delete o._res;
  return o;
}
