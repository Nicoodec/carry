import { simulateShot, flatWorld, AERO } from '../js/physics.js';
const mph = 0.44704;
const tests = [
  ['Driver', 167, 10.9, 2686, 275, 32, 38],
  ['3W', 158, 9.2, 3655, 243, 30, 43],
  ['5I', 132, 12.1, 5361, 194, 31, 47],
  ['7I', 120, 16.3, 7097, 172, 32, 50],
  ['PW', 102, 24.2, 9304, 136, 29, 52],
  ['Amateur Dr', 132, 12.6, 3275, 214, 0, 0],
];
const W = flatWorld('fairway');
for (const [n, bs, vla, spin, carryYd, hYd, land] of tests) {
  const r = simulateShot({ ballSpeed: bs * mph, vla, hla: 0, spin, spinAxis: 0 }, { tempC: 25 }, W);
  console.log(n.padEnd(11), 'carry', (r.carry*1.0936).toFixed(1).padStart(6), 'yd (obj', carryYd, ') h', (r.height*1.0936).toFixed(1), '(obj', hYd, ') land', r.landAngle.toFixed(1), '(obj', land, ') total', (r.total*1.0936).toFixed(1), 'hang', r.hangTime.toFixed(2), 'bounces', r.bounces);
}
const s = simulateShot({ ballSpeed: 120*mph, vla: 16.3, hla: 0, spin: 7097, spinAxis: 0 }, { tempC: 25 }, flatWorld('green'));
console.log('7I on green total-carry', ((s.total - s.carry)).toFixed(2),'m');
const sl = simulateShot({ ballSpeed: 167*mph, vla: 10.9, hla: 0, spin: 2686, spinAxis: 10 }, { tempC: 25 }, W);
console.log('Driver axis 10: side', sl.carrySide.toFixed(1), 'curve', sl.curve.toFixed(1));
const wd = simulateShot({ ballSpeed: 167*mph, vla: 10.9, hla: 0, spin: 2686, spinAxis: 0 }, { tempC: 25, windSpeed: 5, windDir: Math.PI }, W);
console.log('Driver 5m/s into wind carry yd', (wd.carry*1.0936).toFixed(1));
