import { COURSES, courseLayout, buildHole, S_NAME } from '../js/course.js';
const only = process.argv[2];
for (const c of COURSES) {
  if (only && c.id !== only) continue;
  const L = courseLayout(c);
  console.log(c.name, L.holes.map(h=>h.arch+':'+h.length).join(' '));
  let tot=0, bad=[];
  for (const hi of L.holes) {
    const t=performance.now(); const h = buildHole(c, hi, 'yellow'); tot+=performance.now()-t;
    const ps=h.world.surface(h.pin.x,h.pin.z), ts=h.world.surface(h.teePos.x,h.teePos.z);
    if (ps!=='green'||ts!=='tee') bad.push(hi.number+':'+hi.arch+':'+ps+'/'+ts);
    if (!isFinite(h.yards)) bad.push('nan');
  }
  console.log('  avg ms', (tot/18).toFixed(0), 'bad', bad.join(','));
}
