import { playerClubs, gappingTable } from '../js/clubs.js';
for (const mph of [113, 95]) {
  const t = gappingTable(playerClubs({ driverMph: mph, skill: mph>100?1:0.5 }), { tempC: 22 });
  console.log('driver', mph, t.map(r => `${r.id}:${r.carry.toFixed(0)}/${r.total.toFixed(0)}m`).join(' '));
}
