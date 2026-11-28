import { simulateShot, flatWorld, AERO } from '../js/physics.js';
const mph = 0.44704, yd = 1/1.0936;
const tests = [
  [167, 10.9, 2686, 275, 32, 38],[158, 9.2, 3655, 243, 30, 43],[132, 12.1, 5361, 194, 31, 47],
  [120, 16.3, 7097, 172, 32, 50],[102, 24.2, 9304, 136, 29, 52]
];
const W = flatWorld('fairway');
function err(){ let e=0; for(const [bs,vla,spin,c,h,l] of tests){ const r=simulateShot({ballSpeed:bs*mph,vla,hla:0,spin,spinAxis:0},{tempC:25},W);
  e+=((r.carry/yd-c)/3)**2; if(h) e+=((r.height/yd-h)/2)**2; if(l) e+=((r.landAngle-l)/2)**2; } return e; }
let best={...AERO}, be=err();
const keys=['cdHigh','cdS','clA','clP','spinTau','cdLow','reCrit'];
const sc={cdHigh:0.03,cdS:0.1,clA:0.08,clP:0.08,spinTau:6,cdLow:0.05,reCrit:8000};
for(let it=0;it<1500;it++){ const cand={...best}; for(const k of keys) if(Math.random()<0.5) cand[k]=best[k]+(Math.random()-0.5)*2*sc[k]*(1-it/1000);
  cand.clMax=0.42; Object.assign(AERO,cand); const e=err(); if(e<be){be=e;best=cand;} }
Object.assign(AERO,best); console.log(be.toFixed(2), JSON.stringify(best));
for(const [bs,vla,spin,c,h,l] of tests){ const r=simulateShot({ballSpeed:bs*mph,vla,hla:0,spin,spinAxis:0},{tempC:25},W);
 console.log(bs, 'carry',(r.carry/yd).toFixed(1),c,'h',(r.height/yd).toFixed(1),h,'land',r.landAngle.toFixed(1),l,'total',(r.total/yd).toFixed(1)); }
