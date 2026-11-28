import { simulateShot, flatWorld } from '../js/physics.js';
const mph=0.44704, yd=1/1.0936;
const T=[['Dr',167,10.9,2686],['3W',158,9.2,3655],['5I',132,12.1,5361],['7I',120,16.3,7097],['PW',102,24.2,9304],['SW 60m',70,30,8500],['chip',20,25,3000]];
for (const s of ['fairway','green','rough']) { const W=flatWorld(s); let line=s.padEnd(8);
 for(const [n,bs,v,sp] of T){ const r=simulateShot({ballSpeed:bs*mph,vla:v,hla:0,spin:sp,spinAxis:0},{tempC:25},W); line+=` ${n}:${((r.total-r.carry)/yd).toFixed(1)}`; } console.log(line); }
