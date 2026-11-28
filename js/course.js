// ─────────────────────────────────────────────────────────────
//  CARRY · Generador procedural de campos par 3
//  Cada hoyo se construye en rejillas (raster) de altura y superficie,
//  compartidas por el render 3D y la física (misma "verdad" del terreno).
//  Cada hoyo tiene un ARQUETIPO de arquitectura clásica de par 3
//  (green isla, redan, biarritz, ponchera, meseta, barranco…).
// ─────────────────────────────────────────────────────────────
import { rng, makeNoise, catmull, cumulative, distToPolyline, clamp, smoothstep, lerp, DEG } from './util.js';
import { BALL } from './physics.js';

// Códigos de superficie en el raster
export const S = { ob: 0, deep: 1, rough: 2, first: 3, fairway: 4, fringe: 5, green: 6, tee: 7, bunker: 8, water: 9, waste: 10, path: 11 };
export const S_NAME = ['ob', 'deep', 'rough', 'first', 'fairway', 'fringe', 'green', 'tee', 'bunker', 'water', 'waste', 'path'];

// ── Horas del día (cielo, sol, niebla) ──
export const TIMES = {
  midday: { label: 'Mediodía', elevation: 58, azimuth: 170, turbidity: 3.5, rayleigh: 1.0, exposure: 0.58, sun: 0xfff4e5, sunI: 3.3, hemi: 0.95, fogNear: 500, fogFar: 3600, clouds: 0.5 },
  morning: { label: 'Mañana', elevation: 15, azimuth: 95, turbidity: 5, rayleigh: 2.0, exposure: 0.64, sun: 0xffe2bd, sunI: 2.7, hemi: 1.05, fogNear: 160, fogFar: 2200, clouds: 0.35, mist: true },
  afternoon: { label: 'Tarde', elevation: 30, azimuth: 235, turbidity: 6, rayleigh: 1.6, exposure: 0.6, sun: 0xfff0d8, sunI: 3.1, hemi: 0.95, fogNear: 450, fogFar: 3400, clouds: 0.6 },
  golden: { label: 'Hora dorada', elevation: 9, azimuth: 255, turbidity: 7, rayleigh: 2.6, exposure: 0.56, sun: 0xffc78e, sunI: 2.8, hemi: 0.8, fogNear: 400, fogFar: 3000, clouds: 0.55 },
  sunset: { label: 'Atardecer', elevation: 3.2, azimuth: 262, turbidity: 10, rayleigh: 3.2, exposure: 0.52, sun: 0xff9a5a, sunI: 2.3, hemi: 0.68, fogNear: 350, fogFar: 2800, clouds: 0.7 },
  overcast: { label: 'Nublado', elevation: 40, azimuth: 200, turbidity: 18, rayleigh: 4.5, exposure: 0.5, sun: 0xe8ecf0, sunI: 1.2, hemi: 1.6, fogNear: 220, fogFar: 2200, clouds: 1.0 },
};

// ── Arquetipos de par 3 ──
export const ARCH = {
  classic: { name: 'Clásico', desc: 'Green defendido por búnkeres' },
  island: { name: 'Green isla', desc: 'Agua alrededor de todo el green' },
  lake: { name: 'Sobre el lago', desc: 'Carry completo sobre el agua' },
  creek: { name: 'Arroyo', desc: 'Un arroyo cruza delante del green' },
  ocean: { name: 'Sobre el mar', desc: 'Carry sobre un entrante del mar entre acantilados' },
  ravine: { name: 'Barranco', desc: 'Carry sobre un barranco profundo' },
  redan: { name: 'Redan', desc: 'Green en diagonal que cae hacia atrás, búnker profundo delante' },
  biarritz: { name: 'Biarritz', desc: 'Green larguísimo con una vaguada en medio' },
  punchbowl: { name: 'Ponchera', desc: 'Green en una hondonada: las laderas devuelven la bola' },
  plateau: { name: 'Meseta', desc: 'Green elevado con caídas a todos lados' },
  postage: { name: 'Sello', desc: 'Green diminuto rodeado de pot bunkers' },
  downhill: { name: 'Cuesta abajo', desc: 'Gran desnivel desde un tee elevado' },
  uphill: { name: 'Cuesta arriba', desc: 'Green en alto: un palo más' },
  tiered: { name: 'Dos niveles', desc: 'Green con un escalón marcado' },
  fortress: { name: 'Fortaleza', desc: 'Green rodeado de arena' },
};

// ── Temas de campo ──
const C = (a) => a;
export const THEMES = {
  parkland: {
    label: 'Parkland', altitude: 180,
    hills: 5.5, hillScale: 1 / 210, corridorCalm: 0.45,
    trees: ['oak', 'oak', 'maple', 'birch', 'pine'], treeDensity: 1.0, treeH: [11, 19],
    waterChance: 0.4, bunkerStyle: 'classic', waste: false, fescue: false,
    wind: [0.5, 4.5], elevation: 6,
    colors: {
      fairway: [92, 160, 62], green: [86, 172, 72], fringe: [78, 150, 60], tee: [90, 165, 64], first: [76, 140, 54],
      rough: [62, 118, 44], deep: [54, 100, 38], ob: [58, 96, 40], bunker: [233, 219, 182], water: [40, 70, 60], waste: [205, 186, 140], path: [160, 154, 140], rock: [120, 116, 104],
    },
    leaf: { default: [[58, 108, 40], [66, 118, 44], [48, 92, 36], [82, 124, 48], [72, 112, 40]], pine: [[34, 70, 40], [40, 80, 44]], birch: [[96, 140, 56], [110, 150, 60]] },
    scatter: { bush: 1, tuft: 1, flower: 0.4, rock: 0.15 },
    mountains: { h: 70, color: 0x6d8a73, dist: 1500 },
    ocean: false,
    arch: { classic: 4, lake: 2, tiered: 2, plateau: 1, punchbowl: 1, redan: 1, biarritz: 1, creek: 1, fortress: 1, downhill: 1, uphill: 1 },
  },
  autumn: {
    label: 'Otoño', altitude: 300,
    hills: 7, hillScale: 1 / 190, corridorCalm: 0.45,
    trees: ['maple', 'maple', 'oak', 'birch', 'oak', 'pine'], treeDensity: 1.15, treeH: [10, 18],
    waterChance: 0.35, bunkerStyle: 'classic', waste: false, fescue: false,
    wind: [1, 5], elevation: 8,
    colors: {
      fairway: [104, 156, 60], green: [90, 166, 70], fringe: [86, 146, 58], tee: [100, 160, 62], first: [92, 138, 54],
      rough: [96, 120, 50], deep: [122, 108, 56], ob: [112, 98, 56], bunker: [230, 214, 176], water: [42, 66, 62], waste: [196, 170, 120], path: [150, 140, 126], rock: [118, 110, 98],
    },
    leaf: {
      default: [[214, 92, 28], [226, 140, 36], [178, 48, 30], [234, 182, 58], [196, 116, 40], [150, 128, 44], [104, 118, 48]],
      birch: [[236, 196, 70], [226, 176, 56]], pine: [[36, 72, 44], [44, 80, 46]],
    },
    speckle: { colors: [[200, 96, 30], [220, 150, 50], [170, 60, 30]], density: 0.12, codes: ['rough', 'deep', 'ob', 'first'] },
    scatter: { bush: 0.8, tuft: 0.6, flower: 0, rock: 0.3 },
    mountains: { h: 120, color: 0x7a6e78, dist: 1500 },
    ocean: false,
    arch: { classic: 3, lake: 2, creek: 2, tiered: 2, plateau: 2, punchbowl: 1, redan: 1, downhill: 1, uphill: 2 },
  },
  links: {
    label: 'Links', altitude: 5,
    hills: 7.5, hillScale: 1 / 90, corridorCalm: 0.6,
    trees: ['gorse'], treeDensity: 0.35, treeH: [1.4, 2.6],
    waterChance: 0.1, bunkerStyle: 'pot', waste: false, fescue: true,
    wind: [3, 9], elevation: 3,
    colors: {
      fairway: [128, 160, 72], green: [96, 160, 70], fringe: [112, 152, 66], tee: [120, 158, 70], first: [118, 146, 66],
      rough: [128, 138, 70], deep: [176, 160, 98], ob: [150, 142, 90], bunker: [222, 204, 160], water: [40, 70, 80], waste: [200, 182, 140], path: [160, 154, 140], rock: [112, 112, 108],
    },
    leaf: { default: [[255, 255, 255]] },
    scatter: { bush: 0.2, tuft: 1.6, flower: 0.15, rock: 0.4 },
    mountains: { h: 0, color: 0x8aa0a0, dist: 1500 },
    ocean: 'side',
    arch: { classic: 3, ocean: 3, postage: 2, redan: 2, biarritz: 2, punchbowl: 2, fortress: 1, plateau: 1 },
  },
  heath: {
    label: 'Brezal', altitude: 90,
    hills: 6, hillScale: 1 / 140, corridorCalm: 0.5,
    trees: ['pine', 'pine', 'birch', 'birch', 'fir'], treeDensity: 0.8, treeH: [10, 20],
    waterChance: 0.15, bunkerStyle: 'heath', waste: true, fescue: false,
    wind: [1.5, 6], elevation: 6,
    colors: {
      fairway: [116, 160, 70], green: [92, 168, 72], fringe: [102, 150, 64], tee: [112, 160, 68], first: [108, 142, 62],
      rough: [110, 128, 62], deep: [116, 84, 110], ob: [98, 80, 92], bunker: [228, 210, 168], water: [42, 66, 70], waste: [208, 188, 146], path: [160, 150, 132], rock: [130, 124, 112],
    },
    leaf: { default: [[48, 86, 46], [56, 96, 50]], birch: [[110, 150, 66], [124, 158, 70]], pine: [[34, 72, 44], [42, 80, 46]] },
    speckle: { colors: [[150, 80, 150], [126, 64, 128], [176, 110, 170]], density: 0.22, codes: ['deep', 'ob', 'waste'] },
    scatter: { bush: 1.2, tuft: 1, flower: 0, rock: 0.2, heather: 1.6 },
    mountains: { h: 60, color: 0x77808f, dist: 1500 },
    ocean: false,
    arch: { classic: 3, fortress: 2, redan: 2, punchbowl: 2, plateau: 2, ravine: 1, biarritz: 1, tiered: 1 },
  },
  mountain: {
    label: 'Montaña', altitude: 1400,
    hills: 16, hillScale: 1 / 260, corridorCalm: 0.4,
    trees: ['pine', 'pine', 'pine', 'fir'], treeDensity: 1.35, treeH: [14, 26],
    waterChance: 0.3, bunkerStyle: 'classic', waste: false, fescue: false,
    wind: [0.5, 5], elevation: 22,
    colors: {
      fairway: [84, 156, 64], green: [80, 168, 74], fringe: [72, 146, 60], tee: [84, 160, 66], first: [70, 134, 54],
      rough: [58, 110, 46], deep: [70, 96, 52], ob: [62, 86, 50], bunker: [236, 228, 206], water: [36, 72, 84], waste: [190, 180, 150], path: [150, 146, 136], rock: [118, 118, 120],
    },
    leaf: { default: [[34, 72, 44], [40, 82, 48], [30, 64, 40]] },
    scatter: { bush: 0.6, tuft: 0.6, flower: 0.2, rock: 1.4 },
    mountains: { h: 380, color: 0x5d6f80, dist: 1700, snow: true },
    ocean: false,
    arch: { classic: 2, downhill: 4, ravine: 2, plateau: 2, creek: 2, uphill: 1, tiered: 1 },
  },
  alpine: {
    label: 'Alpino', altitude: 1850,
    hills: 18, hillScale: 1 / 240, corridorCalm: 0.4,
    trees: ['fir', 'fir', 'larch', 'larch', 'pine'], treeDensity: 1.2, treeH: [12, 24],
    waterChance: 0.35, bunkerStyle: 'classic', waste: false, fescue: false,
    wind: [1, 5], elevation: 26,
    colors: {
      fairway: [80, 160, 70], green: [76, 170, 78], fringe: [70, 148, 64], tee: [80, 162, 70], first: [72, 138, 58],
      rough: [76, 124, 56], deep: [96, 118, 70], ob: [88, 106, 72], bunker: [238, 232, 216], water: [52, 110, 120], waste: [190, 184, 160], path: [150, 146, 136], rock: [132, 132, 136],
    },
    leaf: { default: [[30, 66, 44], [36, 74, 48]], larch: [[208, 170, 60], [190, 160, 64], [110, 140, 60]] },
    speckle: { colors: [[220, 200, 60], [200, 120, 190], [240, 240, 240]], density: 0.05, codes: ['rough', 'deep'] },
    scatter: { bush: 0.4, tuft: 0.8, flower: 0.8, rock: 2.0 },
    mountains: { h: 700, color: 0x6a7686, dist: 1400, snow: true },
    ocean: false,
    arch: { classic: 2, downhill: 4, ravine: 2, creek: 3, lake: 1, plateau: 2, uphill: 1 },
  },
  desert: {
    label: 'Desierto', altitude: 350,
    hills: 6, hillScale: 1 / 150, corridorCalm: 0.5,
    trees: ['palm', 'palm', 'cactus'], treeDensity: 0.32, treeH: [8, 14],
    waterChance: 0.5, bunkerStyle: 'classic', waste: true, fescue: false,
    wind: [1, 6], elevation: 8,
    colors: {
      fairway: [104, 168, 66], green: [88, 176, 74], fringe: [94, 156, 62], tee: [100, 168, 68], first: [96, 150, 60],
      rough: [128, 140, 74], deep: [196, 164, 116], ob: [200, 160, 112], bunker: [240, 226, 196], water: [30, 80, 90], waste: [212, 176, 128], path: [180, 164, 140], rock: [170, 130, 96],
    },
    leaf: { default: [[86, 132, 56], [96, 140, 60]], cactus: [[74, 120, 64], [84, 128, 70]] },
    scatter: { bush: 0.7, tuft: 0.3, flower: 0, rock: 1.2 },
    mountains: { h: 190, color: 0xb48868, dist: 1600 },
    ocean: false,
    arch: { classic: 2, island: 3, lake: 2, fortress: 2, plateau: 2, postage: 1, biarritz: 1 },
  },
  canyon: {
    label: 'Cañón', altitude: 900,
    hills: 10, hillScale: 1 / 170, corridorCalm: 0.45,
    trees: ['cactus', 'umbrella', 'cypress'], treeDensity: 0.3, treeH: [6, 12],
    waterChance: 0.2, bunkerStyle: 'classic', waste: true, fescue: false,
    wind: [1, 7], elevation: 16,
    colors: {
      fairway: [108, 160, 66], green: [90, 170, 74], fringe: [100, 150, 62], tee: [106, 160, 66], first: [118, 144, 64],
      rough: [146, 132, 80], deep: [178, 116, 74], ob: [170, 98, 62], bunker: [238, 206, 170], water: [40, 90, 96], waste: [204, 132, 88], path: [180, 150, 120], rock: [168, 84, 52],
    },
    leaf: { default: [[104, 124, 66], [92, 112, 58]], cactus: [[78, 122, 66]], cypress: [[52, 82, 48]] },
    scatter: { bush: 0.8, tuft: 0.2, flower: 0, rock: 2.2 },
    mountains: { h: 260, color: 0xa65a38, dist: 1300, mesa: true },
    ocean: false,
    arch: { classic: 1, ravine: 4, plateau: 3, downhill: 2, fortress: 1, uphill: 1, punchbowl: 1, island: 1 },
  },
  tropical: {
    label: 'Isla tropical', altitude: 20,
    hills: 9, hillScale: 1 / 130, corridorCalm: 0.5,
    trees: ['palm', 'palm', 'umbrella', 'palm'], treeDensity: 0.7, treeH: [9, 16],
    waterChance: 0.3, bunkerStyle: 'volcanic', waste: false, fescue: false,
    wind: [2, 7], elevation: 10,
    colors: {
      fairway: [76, 170, 62], green: [72, 182, 80], fringe: [70, 160, 60], tee: [76, 170, 64], first: [66, 150, 54],
      rough: [58, 138, 48], deep: [48, 112, 44], ob: [44, 96, 40], bunker: [66, 62, 64], water: [24, 96, 110], waste: [58, 52, 52], path: [120, 110, 100], rock: [46, 42, 44],
    },
    leaf: { default: [[60, 150, 52], [74, 164, 60], [52, 132, 48]], umbrella: [[48, 128, 46], [64, 146, 54]] },
    speckle: { colors: [[230, 70, 120], [250, 160, 40], [250, 240, 240]], density: 0.04, codes: ['rough', 'deep'] },
    scatter: { bush: 1.4, tuft: 0.6, flower: 0.6, rock: 1.4 },
    mountains: { h: 420, color: 0x3e5a48, dist: 1600, volcano: true },
    ocean: 'all',
    arch: { classic: 2, ocean: 4, island: 2, plateau: 2, punchbowl: 1, downhill: 2, fortress: 1 },
  },
  sakura: {
    label: 'Jardín japonés', altitude: 120,
    hills: 5, hillScale: 1 / 160, corridorCalm: 0.5,
    trees: ['cherry', 'cherry', 'maple', 'pine', 'cypress'], treeDensity: 0.9, treeH: [7, 14],
    waterChance: 0.5, bunkerStyle: 'classic', waste: false, fescue: false,
    wind: [0.5, 3.5], elevation: 6,
    colors: {
      fairway: [98, 166, 70], green: [88, 178, 80], fringe: [82, 154, 64], tee: [96, 168, 70], first: [84, 146, 60],
      rough: [78, 138, 58], deep: [70, 118, 54], ob: [62, 104, 50], bunker: [246, 242, 232], water: [36, 76, 74], waste: [200, 190, 170], path: [170, 162, 150], rock: [112, 112, 110],
    },
    leaf: {
      default: [[236, 128, 168], [242, 148, 182], [228, 112, 156], [248, 172, 198]],
      maple: [[200, 50, 46], [220, 80, 50], [180, 40, 50]], pine: [[36, 74, 46], [44, 84, 50]], cypress: [[44, 80, 50]],
    },
    speckle: { colors: [[236, 150, 180], [242, 176, 200]], density: 0.025, codes: ['rough', 'deep', 'ob'] },
    scatter: { bush: 1.2, tuft: 0.5, flower: 0.7, rock: 0.8 },
    mountains: { h: 160, color: 0x7d8aa0, dist: 1500 },
    ocean: false,
    arch: { classic: 2, lake: 3, island: 2, creek: 2, tiered: 2, punchbowl: 1, biarritz: 1, fortress: 1 },
  },
};
void C;

// ── Campos ──
export const COURSES = [
  { id: 'roble', name: 'Valle del Roble', theme: 'parkland', time: 'midday', seed: 'roble-1987', len: [85, 165], desc: 'Parkland clásico: robles centenarios, lagos y greens defendidos', rating: 'Media' },
  { id: 'otono', name: 'Robledal de Otoño', theme: 'autumn', time: 'golden', seed: 'otono-arce', len: [80, 160], desc: 'Arces rojos y dorados al caer la tarde, arroyos y greens en alto', rating: 'Media' },
  { id: 'lagos', name: 'Lagos Escondidos', theme: 'parkland', time: 'afternoon', seed: 'lagos-h2o', len: [90, 170], desc: 'Agua en casi todos los hoyos: carries, arroyos y dos greens isla', rating: 'Difícil', arch: { lake: 4, island: 3, creek: 3, classic: 1, tiered: 1 }, waterChance: 0.7 },
  { id: 'acantilados', name: 'Acantilados del Norte', theme: 'links', time: 'overcast', seed: 'links-atl', len: [70, 150], desc: 'Links sobre el Atlántico: carries sobre el mar, viento y pot bunkers', rating: 'Muy difícil' },
  { id: 'brezal', name: 'Brezal Real', theme: 'heath', time: 'morning', seed: 'brezal-1904', len: [80, 165], desc: 'Heathland con brezo morado, pinos y abedules entre la niebla', rating: 'Difícil' },
  { id: 'sierra', name: 'Sierra de los Pinos', theme: 'mountain', time: 'midday', seed: 'pinos-2100', len: [75, 180], desc: 'Montaña a 1400 m: tees colgados sobre el valle y barrancos', rating: 'Difícil' },
  { id: 'glaciar', name: 'Glaciar Alpino', theme: 'alpine', time: 'morning', seed: 'glaciar-1850', len: [80, 185], desc: 'A 1850 m entre alerces y picos nevados: la bola vuela', rating: 'Difícil' },
  { id: 'dunas', name: 'Oasis de las Dunas', theme: 'desert', time: 'afternoon', seed: 'oasis-77', len: [60, 145], desc: 'Desierto: áreas de arena, palmeras y greens isla', rating: 'Media' },
  { id: 'canon', name: 'Cañón Rojo', theme: 'canyon', time: 'sunset', seed: 'canon-rojo', len: [75, 175], desc: 'Roca roja al atardecer: barrancos y greens sobre mesetas', rating: 'Muy difícil' },
  { id: 'volcan', name: 'Isla Volcánica', theme: 'tropical', time: 'golden', seed: 'volcan-lava', len: [70, 160], desc: 'Isla tropical: arena negra volcánica y carries sobre el océano', rating: 'Muy difícil' },
  { id: 'cerezo', name: 'Jardín del Cerezo', theme: 'sakura', time: 'morning', seed: 'sakura-hanami', len: [60, 140], desc: 'Jardín japonés en flor: estanques, puentes de agua y arena blanca', rating: 'Media' },
  { id: 'pitch', name: 'El Pitch & Putt', theme: 'parkland', time: 'afternoon', seed: 'pitch-putt-9', len: [40, 95], desc: 'Hoyos cortos de wedge para afinar el juego corto', rating: 'Fácil', arch: { classic: 3, postage: 3, tiered: 2, punchbowl: 2, plateau: 2, lake: 1 } },
];

// Barras de salida
export const TEES = {
  black: { label: 'Negras', color: 0x111111, scale: 1.06 },
  white: { label: 'Blancas', color: 0xffffff, scale: 1.0 },
  yellow: { label: 'Amarillas', color: 0xf3c63a, scale: 0.93 },
  blue: { label: 'Azules', color: 0x2f6bd8, scale: 0.86 },
  red: { label: 'Rojas', color: 0xd83a2f, scale: 0.8 },
};

// ── Descripción de un campo (barato: no genera terreno) ──
export function courseLayout(course) {
  const r = rng(course.seed);
  const theme = THEMES[course.theme];
  const weights = { ...theme.arch, ...(course.arch || {}) };
  const [lo, hi] = course.len || [80, 170];
  // arquetipos: variedad, sin repetir seguidos y con tope por campo
  const counts = {};
  const archs = [];
  for (let i = 0; i < 18; i++) {
    let pick = 'classic';
    for (let t = 0; t < 40; t++) {
      const tot = Object.values(weights).reduce((a, b) => a + b, 0);
      let x = r() * tot;
      for (const [k, w] of Object.entries(weights)) { x -= w; if (x <= 0) { pick = k; break; } }
      const cap = pick === 'classic' ? 5 : 3;
      if (archs[i - 1] !== pick && (counts[pick] || 0) < cap) break;
    }
    counts[pick] = (counts[pick] || 0) + 1;
    archs.push(pick);
  }
  // longitudes repartidas para que haya variedad de palos
  const lens = archs.map((_, i) => lo + (((i * 7 + 3) % 18) / 17) * (hi - lo));
  for (let i = lens.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [lens[i], lens[j]] = [lens[j], lens[i]]; }
  const holes = archs.map((arch, i) => {
    const hr = rng(course.seed + ':' + (i + 1));
    let len = lens[i] + hr.range(-6, 6);
    if (arch === 'postage') len = Math.min(len, lo + (hi - lo) * 0.35);
    if (arch === 'ocean' || arch === 'ravine' || arch === 'lake') len = Math.max(len, lo + (hi - lo) * 0.3 + 15);
    if (arch === 'biarritz' || arch === 'redan') len = Math.max(len, lo + (hi - lo) * 0.45);
    return { number: i + 1, par: 3, length: Math.round(len), seed: course.seed + ':' + (i + 1), hcp: 0, arch };
  });
  // Hándicap de hoyo por dificultad (longitud + arquetipo)
  const diff = { island: 25, ocean: 30, ravine: 22, lake: 18, postage: 12, redan: 14, biarritz: 10, plateau: 12, fortress: 12 };
  const ord = holes.map((h, i) => ({ i, d: h.length + (diff[h.arch] || 0) })).sort((a, b) => b.d - a.d);
  ord.forEach((o, k) => (holes[o.i].hcp = k + 1));
  return { ...course, holes, par: 54 };
}

// ── Generación completa de un hoyo ──
export function buildHole(course, holeInfo, teeKey = 'white', opts = {}) {
  const theme = THEMES[course.theme];
  const arch = holeInfo.arch || 'classic';
  const r = rng(holeInfo.seed);
  const noise = makeNoise(holeInfo.seed + ':n');
  const noise2 = makeNoise(holeInfo.seed + ':m');
  const L = holeInfo.length * 1.06; // trazado desde las negras

  // ── Línea central (ligera curva) ──
  const ctrl = [[0, 0]];
  let heading = r.range(-0.08, 0.08);
  let px = 0, pz = 0;
  const pushAlong = (d, turn = 0) => { heading += turn; px += Math.sin(heading) * d; pz += Math.cos(heading) * d; ctrl.push([px, pz]); };
  pushAlong(L * 0.5, r.range(-0.07, 0.07));
  pushAlong(L * 0.5, r.range(-0.1, 0.1));
  const center = catmull(ctrl, 14);
  const cum = cumulative(center);
  const pathLen = cum[cum.length - 1];
  const greenPt = center[center.length - 1];
  const gp2 = center[center.length - 4];
  const greenDir = Math.atan2(greenPt[0] - gp2[0], greenPt[1] - gp2[1]);
  const pointAt = (s) => {
    s = clamp(s, 0, pathLen);
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    const a = center[i - 1], b = center[i];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[0] - a[0], b[1] - a[1])];
  };

  // ── Tees ──
  const tees = {};
  for (const [k, t] of Object.entries(TEES)) {
    const s = clamp(pathLen - holeInfo.length * t.scale, 0, pathLen * 0.35);
    const p = pointAt(s);
    tees[k] = { x: p[0], z: p[1], heading: p[2], s };
  }
  const teeBox = { s0: 0, s1: Math.max(...Object.values(tees).map((t) => t.s)) + 6 };

  // ── Green (forma según arquetipo) ──
  const side = r.sign();
  let gR = clamp(6 + L * 0.045, 7.5, 14) * r.range(0.9, 1.1);
  let ax = r.range(0.8, 1.15), gdir = greenDir + r.range(-0.3, 0.3);
  let tilt = r.range(0.01, 0.022), tiltDir = greenDir + Math.PI + r.range(-0.6, 0.6);
  let tier = r() < 0.3 ? { off: r.range(-0.25, 0.25), h: r.range(0.3, 0.5), dir: greenDir + r.range(-0.4, 0.4) } : null;
  let swale = null;
  if (arch === 'postage') { gR = r.range(5.2, 6.6); ax = r.range(0.9, 1.1); tier = null; }
  if (arch === 'redan') { ax = 1.6; gdir = greenDir + side * 0.7; tilt = 0.03; tiltDir = greenDir - side * 0.55; tier = null; }
  if (arch === 'biarritz') { ax = 1.85; gdir = greenDir; gR *= 1.05; tier = null; swale = { depth: r.range(0.7, 1.0), off: r.range(-0.1, 0.1) }; }
  if (arch === 'tiered') tier = { off: r.range(-0.15, 0.15), h: r.range(0.7, 0.95), dir: greenDir + r.range(-0.25, 0.25) };
  if (arch === 'punchbowl') { tilt *= 0.5; }
  if (arch === 'plateau') { gR *= 0.92; }
  const green = {
    x: greenPt[0], z: greenPt[1], r: gR, ax, dir: gdir,
    lobes: [r.range(0, 6.28), r.range(0, 6.28), r.range(0, 6.28)],
    lobeAmp: [r.range(0.05, 0.14), r.range(0.03, 0.1), r.range(0.02, 0.06)],
    tilt, tiltDir, tier, swale, seedU: r.range(0, 1000),
  };
  const greenRadius = (ang) => {
    const a = ang - green.dir;
    let rr = green.r * (1 + green.lobeAmp[0] * Math.sin(2 * a + green.lobes[0]) + green.lobeAmp[1] * Math.sin(3 * a + green.lobes[1]) + green.lobeAmp[2] * Math.sin(5 * a + green.lobes[2]));
    const c = Math.cos(a), s = Math.sin(a);
    rr *= 1 / Math.sqrt((c * c) / (green.ax * green.ax) + s * s);
    return rr;
  };
  const greenDist = (x, z) => {
    const dx = x - green.x, dz = z - green.z;
    return Math.hypot(dx, dz) - greenRadius(Math.atan2(dx, dz));
  };
  const greenFront = pathLen - greenRadius(greenDir + Math.PI);

  // ── Calle de aproximación ──
  const fwStart = Math.max(pathLen * 0.45, pathLen - 50);
  const fwEnd = pathLen - gR * 0.9;
  const fwBase = theme.fescue ? r.range(30, 40) : r.range(24, 34);
  const fwWidth = (s) => {
    let w = fwBase * (1 + 0.18 * noise.perlin(s / 60, 3.7));
    w *= lerp(0.65, 1, smoothstep(fwStart, fwStart + 30, s));
    w *= lerp(0.6, 1, smoothstep(fwEnd + 5, fwEnd - 40, s));
    return w;
  };

  // ── Desnivel general ──
  let elev = theme.elevation * r.range(-0.6, 0.6);
  let teeLift = 0.8;
  if (arch === 'downhill') { elev = -(theme.elevation * 0.9 + 7) * r.range(0.85, 1.25); teeLift = 2.5; }
  if (arch === 'uphill') elev = (theme.elevation * 0.4 + 5) * r.range(0.8, 1.2);

  // ── Barranco / entrante de mar ──
  let chasm = null;
  if (arch === 'ravine' || arch === 'ocean') {
    const s0 = clamp(pathLen * r.range(0.22, 0.35), 18, pathLen * 0.45);
    const s1 = greenFront - r.range(5, 9);
    chasm = { s0, s1, depth: arch === 'ocean' ? r.range(13, 19) : r.range(9, 15), water: arch === 'ocean', wall: r.range(5, 8) };
  }

  // ── Agua ──
  const waters = [];
  const blobs = (cx, cz, rad, n, rr) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push({ x: cx + rr.range(-rad, rad) * 0.7, z: cz + rr.range(-rad, rad) * 0.7, r: rad * rr.range(0.55, 1) });
    return out;
  };
  const waterChance = course.waterChance ?? theme.waterChance;
  if (arch === 'island') {
    waters.push({ kind: 'island', inner: 3.2, outer: gR + r.range(14, 22) });
  } else if (arch === 'lake') {
    const bl = [];
    const a0 = clamp(pathLen * 0.22, 15, 40), a1 = greenFront - 3;
    for (let s = a0; s <= a1; s += 9) {
      const p = pointAt(s);
      const rad = r.range(13, 20);
      bl.push({ x: p[0] + r.range(-6, 6), z: p[1], r: rad });
    }
    // brazos laterales
    const pm = pointAt((a0 + a1) / 2);
    bl.push({ x: pm[0] + side * r.range(18, 28), z: pm[1] + r.range(-10, 10), r: r.range(14, 22) });
    waters.push({ kind: 'lake', blobs: bl });
  } else if (arch === 'creek' || arch === 'ravine') {
    const s = arch === 'ravine' ? (chasm.s0 + chasm.s1) / 2 : clamp(greenFront - r.range(10, 24), pathLen * 0.35, pathLen);
    const p = pointAt(s);
    const pts = [];
    const nx = Math.cos(p[2]), nz = -Math.sin(p[2]);
    const span = arch === 'ravine' ? 4 : 7;
    for (let i = -span; i <= span; i++) {
      const o = i * 16;
      const wob = arch === 'ravine' ? r.range(-2, 2) : r.range(-7, 7);
      pts.push([p[0] + nx * o + Math.sin(p[2]) * wob, p[1] + nz * o + Math.cos(p[2]) * wob]);
    }
    const line = catmull(pts, 8);
    waters.push({ kind: 'creek', line, cum: cumulative(line), width: arch === 'ravine' ? r.range(3, 5) : r.range(3.5, 6.5) });
  } else if (arch !== 'ocean' && arch !== 'postage' && r() < waterChance * 0.45) {
    // estanque lateral
    const s = r.range(pathLen * 0.5, greenFront - 4);
    const p = pointAt(s);
    const off = fwWidth(s) / 2 + r.range(6, 14);
    const cx = p[0] + Math.cos(p[2]) * off * side, cz = p[1] - Math.sin(p[2]) * off * side;
    waters.push({ kind: 'side', blobs: blobs(cx, cz, r.range(14, 24), 5, r) });
  }
  const waterDist = (x, z) => {
    let d = Infinity;
    for (const w of waters) {
      if (w.kind === 'island') {
        const g = greenDist(x, z);
        const wob = 1.5 * noise2.perlin(x / 10, z / 10);
        d = Math.min(d, Math.max(w.inner - g + wob, g - w.outer + wob));
      } else if (w.kind === 'creek') {
        const q = distToPolyline(x, z, w.line);
        d = Math.min(d, q.d - w.width / 2 - 1.0 * noise2.perlin(x / 9, z / 9));
      } else {
        for (const b of w.blobs) d = Math.min(d, Math.hypot(x - b.x, z - b.z) - b.r * (1 + 0.14 * noise2.perlin(x / 14, z / 14)));
      }
    }
    return d;
  };

  // ── Búnkeres ──
  const bunkers = [];
  const pot = theme.bunkerStyle === 'pot' || arch === 'postage';
  const addBunker = (cx, cz, size, elong, dir, depth, potB = pot) => {
    const parts = [];
    const n = potB ? 1 : r.int(2, 4);
    for (let i = 0; i < n; i++) {
      const t = (i / Math.max(1, n - 1) - 0.5) * elong;
      parts.push({ x: cx + Math.sin(dir) * t + r.range(-1, 1), z: cz + Math.cos(dir) * t + r.range(-1, 1), r: size * r.range(0.55, 1) });
    }
    bunkers.push({ parts, depth, x: cx, z: cz, size: size + elong / 2, pot: potB });
  };
  const ringBunker = (ang, sz, gap, elong, depth, potB) => {
    const gr = greenRadius(ang);
    const off = gr + sz * 0.8 + gap;
    addBunker(green.x + Math.sin(ang) * off, green.z + Math.cos(ang) * off, sz, elong, ang + Math.PI / 2, depth, potB);
  };
  const front = greenDir + Math.PI;
  if (arch === 'postage') {
    const n = r.int(5, 7);
    for (let i = 0; i < n; i++) ringBunker(front + (i / n) * Math.PI * 2 + r.range(-0.2, 0.2), r.range(1.8, 2.6), r.range(1, 2.2), 0, r.range(1.3, 1.8), true);
  } else if (arch === 'fortress') {
    const n = r.int(5, 7);
    for (let i = 0; i < n; i++) ringBunker(front + (i / n) * Math.PI * 2 + r.range(-0.15, 0.15), pot ? r.range(2, 3) : r.range(3.5, 5.5), r.range(0.8, 1.8), pot ? 0 : r.range(4, 8), pot ? 1.5 : r.range(0.8, 1.2));
  } else if (arch === 'redan') {
    ringBunker(front - side * 0.55, pot ? 3.2 : 5.5, 0.6, pot ? 0 : 11, 1.8);
    ringBunker(greenDir + side * 1.4, pot ? 2.4 : 4, 1.5, pot ? 0 : 6, 1.0);
  } else if (arch !== 'island') {
    const nGs = pot ? r.int(2, 4) : r.int(1, 3) + (arch === 'plateau' ? 1 : 0);
    const used = [];
    for (let i = 0; i < nGs; i++) {
      let a, t = 0;
      do { a = front + r.range(-2.2, 2.2); t++; } while (used.some((u) => Math.abs(u - a) < 0.9) && t < 20);
      used.push(a);
      const sz = pot ? r.range(2.2, 3.2) : r.range(3.5, 6.5);
      ringBunker(a, sz, arch === 'plateau' ? r.range(3, 5) : r.range(1.2, 3), pot ? 0 : r.range(4, 10), pot ? r.range(1.2, 1.7) : r.range(0.7, 1.1));
    }
  }
  // búnker de aproximación en hoyos largos
  if (L > 130 && !chasm && arch !== 'lake' && arch !== 'island' && r() < 0.5) {
    const s = greenFront - r.range(25, 40);
    const p = pointAt(s);
    const off = fwWidth(s) / 2 + r.range(-2, 3);
    addBunker(p[0] + Math.cos(p[2]) * off * -side, p[1] - Math.sin(p[2]) * off * -side, pot ? 2.4 : r.range(4, 6), pot ? 0 : r.range(8, 14), p[2], pot ? 1.3 : 0.7);
  }
  const bunkerDist = (x, z) => {
    let d = Infinity, depth = 0, potB = false;
    for (const b of bunkers) {
      if (Math.abs(x - b.x) > b.size + 12 || Math.abs(z - b.z) > b.size + 12) continue;
      for (const p of b.parts) {
        const dd = Math.hypot(x - p.x, z - p.z) - p.r * (1 + 0.14 * noise2.perlin(x / 4, z / 4));
        if (dd < d) { d = dd; depth = b.depth; potB = b.pot; }
      }
    }
    return { d, depth, pot: potB };
  };

  // ── Límites del raster ──
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of center) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
  minX -= 95; maxX += 95; minZ -= 45; maxZ += 70;
  const W = maxX - minX, D = maxZ - minZ;
  let cell = 0.4;
  while ((W / cell) * (D / cell) > 1.3e6) cell += 0.05;
  const nx = Math.ceil(W / cell) + 1, nz = Math.ceil(D / cell) + 1;

  const surf = new Uint8Array(nx * nz);
  const height = new Float32Array(nx * nz);
  const along = new Float32Array(nx * nz);
  const corridor = 62 + r.range(0, 14);
  const tee0 = pointAt(0);
  const baseH = (x, z, dC, s) => {
    const big = noise.fbm(x * theme.hillScale, z * theme.hillScale, 4) * theme.hills;
    const mid = noise2.fbm(x / 45, z / 45, 3) * theme.hills * 0.22;
    const calm = lerp(theme.corridorCalm, 1, smoothstep(10, 55, dC));
    let hgt = (big + mid) * calm;
    hgt += elev * clamp(s / pathLen, 0, 1);
    hgt += smoothstep(18, 40, dC) * (1 - smoothstep(55, 90, dC)) * Math.max(0, noise.perlin(x / 22, z / 22)) * (theme.fescue ? 4 : 2.6);
    if (theme.fescue) hgt += Math.abs(noise2.perlin(x / 30, z / 30)) * 3 * smoothstep(14, 30, dC);
    // cañón: terrazas de roca fuera del corredor
    if (course.theme === 'canyon') hgt += Math.round(Math.max(0, noise2.fbm(x / 70, z / 70, 2)) * 4) * 3.5 * smoothstep(30, 60, dC);
    return hgt;
  };
  const gq = distToPolyline(green.x, green.z, center, cum);
  // cota de referencia del agua (se aplana el terreno alrededor para que la lámina sea coherente)
  let waterBase = null;
  let greenBase = baseH(green.x, green.z, 0, gq.along) + 0.6;
  if (arch === 'plateau') greenBase += r.range(3.2, 5);
  if (arch === 'uphill') greenBase += 1.5;
  const teeBase = baseH(tee0[0], tee0[1], 0, 0) + teeLift;
  if (waters.length && !chasm) {
    const w = waters[0];
    if (w.kind === 'island') waterBase = greenBase - 1.6;
    else if (w.kind === 'creek') { const m = w.line[Math.floor(w.line.length / 2)]; const qq = distToPolyline(m[0], m[1], center, cum); waterBase = baseH(m[0], m[1], qq.d, qq.along) - 0.4; }
    else { const b0 = w.blobs[0]; const qq = distToPolyline(b0.x, b0.z, center, cum); waterBase = Math.min(baseH(b0.x, b0.z, qq.d, qq.along), greenBase - 1.2) - 0.3; }
  }

  for (let j = 0; j < nz; j++) {
    const z = minZ + j * cell;
    for (let i = 0; i < nx; i++) {
      const x = minX + i * cell;
      const idx = j * nx + i;
      const q = distToPolyline(x, z, center, cum);
      const dC = q.d, s = q.along;
      along[idx] = s;
      let hgt = baseH(x, z, dC, s);
      const gd = greenDist(x, z);
      const fw = fwWidth(s) / 2 + 1.4 * noise2.perlin(x / 11, z / 11);
      let code;
      const nC = corridor + 10 * noise.perlin(x / 70, z / 70);
      if (dC > nC + 6 && gd > 40) code = S.ob;
      else if (dC > fw + 17 + 5 * noise2.perlin(x / 25, z / 25)) code = theme.waste ? S.waste : S.deep;
      else if (dC > fw + 2.2) code = (theme.waste && dC > fw + 9 + 4 * noise.perlin(x / 15, z / 15)) ? S.waste : S.rough;
      else if (dC > fw) code = s > fwStart - 8 && s < fwEnd + 6 ? S.first : S.rough;
      else code = s > fwStart && s < fwEnd + 4 ? S.fairway : S.rough;
      const td = (s >= teeBox.s0 - 4 && s <= teeBox.s1) ? dC : Infinity;
      if (td < 7) code = S.tee;
      if (gd < 0) code = S.green;
      else if (gd < 1.3 && code !== S.ob) code = S.fringe;
      const bk = bunkerDist(x, z);
      if (bk.d < 0 && gd > 0.8) code = S.bunker;
      let wd = Infinity;
      if (waters.length) { wd = waterDist(x, z); if (wd < 0 && gd > 2.5 && td > 10) code = S.water; }

      // ── Altura ──
      if (td < 12) hgt = lerp(hgt, teeBase + 0.15 * (s / 50), smoothstep(12, 6.5, td));
      // barranco / mar
      if (chasm) {
        // bordes irregulares (no rectos) y fondo plano
        const sj = s + 9 * noise2.perlin(x / 34, z / 34) + 4 * noise.perlin(x / 9, z / 9);
        const k = smoothstep(chasm.s0 - chasm.wall, chasm.s0, sj) * (1 - smoothstep(chasm.s1, chasm.s1 + chasm.wall, sj)) * (1 - smoothstep(62 + 15 * noise.perlin(x / 40, z / 40), 95, dC));
        if (k > 0) {
          const wallBand = k * (1 - k) * 4;
          hgt -= chasm.depth * k + chasm.depth * 0.22 * wallBand * noise2.ridged(x / 10, z / 10, 3);
          if (k > 0.25 && code !== S.water) code = chasm.water && k > 0.93 ? S.water : (theme.waste ? S.waste : S.deep);
        }
      }
      if (gd < 22) {
        const lx = x - green.x, lz = z - green.z;
        let gh = greenBase;
        gh += (lx * Math.sin(green.tiltDir) + lz * Math.cos(green.tiltDir)) * -green.tilt;
        gh += noise.fbm((x + green.seedU) / 16, z / 16, 2) * 0.32;
        if (green.tier) {
          const tp = lx * Math.sin(green.tier.dir) + lz * Math.cos(green.tier.dir);
          gh += smoothstep(green.tier.off * green.r - 1.2, green.tier.off * green.r + 1.2, tp) * green.tier.h;
        }
        if (green.swale) {
          const tp = (lx * Math.sin(green.dir) + lz * Math.cos(green.dir)) / (green.r * green.ax);
          gh -= green.swale.depth * Math.exp(-(((tp - green.swale.off) / 0.16) ** 2));
        }
        if (gd > 0) {
          if (arch === 'plateau') gh -= smoothstep(0, 9, gd) * (greenBase - baseH(x, z, dC, s) + 0.5);
          else gh -= smoothstep(0, 12, gd) * 0.9;
        }
        if (arch === 'punchbowl') gh += 2.4 * smoothstep(1.5, 7, gd) * (1 - smoothstep(13, 22, gd));
        const k = arch === 'plateau' ? smoothstep(11, -1, gd) : smoothstep(14, -1, gd);
        if (arch === 'punchbowl') hgt = lerp(hgt, gh, smoothstep(22, 0, gd));
        else hgt = lerp(hgt, gh, k);
      }
      if (bk.d < 3.5) {
        const dep = bk.depth;
        if (bk.d < 0) hgt -= dep * smoothstep(0.4, -2.2, bk.d) + 0.08 * noise2.perlin(x / 1.5, z / 1.5);
        else hgt += (bk.pot ? 0.4 : 0.22) * smoothstep(3.5, 0.6, bk.d) * (1 - smoothstep(0.6, 0, bk.d));
      }
      if (waterBase != null && wd < 18 && gd > 1.5) hgt = lerp(hgt, Math.min(hgt, waterBase + Math.max(0, wd) * 0.12), smoothstep(18, 0, wd) * 0.9);
      if (wd < 10 && !chasm) hgt -= smoothstep(10, -3, wd) * 1.8;
      if (wd < 0 && chasm) hgt -= 0.8;
      height[idx] = hgt;
      surf[idx] = code;
    }
  }

  // Nivel del agua y orillas
  let waterLevel = -Infinity;
  if (surf.includes(S.water)) {
    let minEdge = Infinity;
    for (let idx = 0; idx < surf.length; idx++) {
      if (surf[idx] !== S.water) continue;
      const i = idx % nx, j = (idx / nx) | 0;
      if ((i > 0 && surf[idx - 1] !== S.water) || (i < nx - 1 && surf[idx + 1] !== S.water) || (j > 0 && surf[idx - nx] !== S.water) || (j < nz - 1 && surf[idx + nx] !== S.water)) minEdge = Math.min(minEdge, height[idx]);
    }
    waterLevel = minEdge - 0.05;
    let wx0 = nx, wx1 = 0, wz0 = nz, wz1 = 0;
    for (let idx = 0; idx < surf.length; idx++) {
      if (surf[idx] === S.water) {
        height[idx] = Math.min(height[idx], waterLevel - 0.45);
        const i = idx % nx, j = (idx / nx) | 0;
        if (i < wx0) wx0 = i; if (i > wx1) wx1 = i; if (j < wz0) wz0 = j; if (j > wz1) wz1 = j;
      }
    }
    const pad = Math.ceil(30 / cell);
    for (let j = Math.max(0, wz0 - pad); j <= Math.min(nz - 1, wz1 + pad); j++)
      for (let i = Math.max(0, wx0 - pad); i <= Math.min(nx - 1, wx1 + pad); i++) {
        const idx = j * nx + i;
        if (surf[idx] !== S.water && height[idx] < waterLevel + 0.12) height[idx] = waterLevel + 0.12;
      }
  }
  smoothField(height, nx, nz, 1);

  // ── Bandera ──
  const pinR = rng(holeInfo.seed + ':pin:' + (opts.pinDay || 0));
  let pin = null;
  const margin = Math.min(3.2, green.r * 0.45);
  for (let t = 0; t < 300 && !pin; t++) {
    const a = pinR.range(0, Math.PI * 2);
    const rr = Math.sqrt(pinR()) * green.r * green.ax * 0.9;
    const x = green.x + Math.sin(a) * rr, z = green.z + Math.cos(a) * rr;
    if (greenDist(x, z) < -margin) pin = { x, z };
  }
  if (!pin) pin = { x: green.x, z: green.z };

  // ── Árboles ──
  const trees = [];
  const treeR = rng(holeInfo.seed + ':trees');
  const target = Math.floor(((W * D) / 480) * theme.treeDensity);
  const sample = (x, z) => {
    const i = Math.round((x - minX) / cell), j = Math.round((z - minZ) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return { s: S.ob, h: 0, sl: 0 };
    const idx = j * nx + i;
    const sl = i > 0 && i < nx - 1 ? Math.abs(height[idx + 1] - height[idx - 1]) / (2 * cell) : 0;
    return { s: surf[idx], h: height[idx], sl };
  };
  for (let t = 0; t < target * 4 && trees.length < target; t++) {
    const x = treeR.range(minX + 3, maxX - 3), z = treeR.range(minZ + 3, maxZ - 3);
    const smp = sample(x, z);
    if (smp.s !== S.deep && smp.s !== S.ob && smp.s !== S.waste && smp.s !== S.rough) continue;
    if (smp.sl > 0.7) continue; // no en acantilados
    const q = distToPolyline(x, z, center);
    if (greenDist(x, z) < 22) continue;
    if (Math.hypot(x - tee0[0], z - tee0[1]) < 16) continue;
    if (smp.s === S.rough && treeR() > 0.06) continue;
    if (q.d < fwWidth(q.along) / 2 + 9) continue;
    if (noise2.perlin(x / 40, z / 40) < -0.15 && treeR() < 0.7) continue;
    const kind = treeR.pick(theme.trees);
    const hgt = treeR.range(theme.treeH[0], theme.treeH[1]) * (kind === 'cherry' ? 0.75 : kind === 'cypress' ? 1.15 : 1);
    const rad = { pine: hgt * 0.22, fir: hgt * 0.2, larch: hgt * 0.2, palm: 3.2, cactus: 0.8, gorse: hgt * 0.9, cypress: hgt * 0.12, cherry: hgt * 0.5, umbrella: hgt * 0.55 }[kind] ?? hgt * 0.36;
    if (trees.some((o) => Math.abs(o.x - x) < 4 && Math.abs(o.z - z) < 4)) continue;
    trees.push({ x, z, y: smp.h, h: hgt, r: rad, kind, rot: treeR() * 6.28, tint: treeR() });
  }
  // árboles "de autor" junto al green en algunos temas (cerezos, palmeras)
  if (['sakura', 'tropical', 'autumn', 'parkland'].includes(course.theme) && arch !== 'island') {
    const n = treeR.int(1, 3);
    for (let k = 0; k < n; k++) {
      const a = greenDir + treeR.range(0.9, 2.4) * treeR.sign();
      const off = greenRadius(a) + treeR.range(14, 20);
      const x = green.x + Math.sin(a) * off, z = green.z + Math.cos(a) * off;
      const smp = sample(x, z);
      if (smp.s === S.water || smp.s === S.bunker) continue;
      const kind = theme.trees[0];
      const hgt = treeR.range(theme.treeH[0], theme.treeH[1]) * 1.1;
      trees.push({ x, z, y: smp.h, h: hgt, r: kind === 'palm' ? 3.2 : hgt * 0.45, kind, rot: treeR() * 6.28, tint: treeR() });
    }
  }
  const TG = 12;
  const tgrid = new Map();
  for (const t of trees) {
    const k = Math.floor(t.x / TG) + ',' + Math.floor(t.z / TG);
    if (!tgrid.has(k)) tgrid.set(k, []);
    tgrid.get(k).push(t);
  }

  // Estacas de fuera de límites
  const obStakes = [];
  for (let s = 20; s < pathLen + 30; s += 22) {
    const p = pointAt(Math.min(s, pathLen));
    for (const sd of [-1, 1]) {
      const off = corridor + 10 * noise.perlin((p[0] + Math.cos(p[2]) * corridor * sd) / 70, (p[1] - Math.sin(p[2]) * corridor * sd) / 70) + 5;
      obStakes.push({ x: p[0] + Math.cos(p[2]) * off * sd, z: p[1] - Math.sin(p[2]) * off * sd });
    }
  }

  const hole = {
    course, theme, themeKey: course.theme, info: holeInfo, par: 3, number: holeInfo.number, arch,
    center, cum, pathLen, tees, teeKey, green, pin, bunkers, waters, trees, markers: [], obStakes,
    grid: { minX, minZ, cell, nx, nz, W, D }, surf, height, along, waterLevel,
    fwStart, fwEnd, chasm, windBase: theme.wind,
  };
  hole.world = makeWorld(hole, tgrid, TG);
  hole.greenDist = greenDist;
  hole.pointAt = pointAt;
  hole.fwWidth = fwWidth;
  hole.teePos = tees[teeKey] || tees.white;
  hole.yards = Math.hypot(pin.x - hole.teePos.x, pin.z - hole.teePos.z);
  return hole;
}

function smoothField(f, nx, nz, passes) {
  const tmp = new Float32Array(f.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        let s = 0, n = 0;
        for (let dj = -1; dj <= 1; dj++) {
          const jj = j + dj; if (jj < 0 || jj >= nz) continue;
          for (let di = -1; di <= 1; di++) {
            const ii = i + di; if (ii < 0 || ii >= nx) continue;
            s += f[jj * nx + ii]; n++;
          }
        }
        tmp[j * nx + i] = s / n;
      }
    }
    f.set(tmp);
  }
}

// ── Mundo físico a partir del raster ──
function makeWorld(hole, tgrid, TG) {
  const { minX, minZ, cell, nx, nz } = hole.grid;
  const H = hole.height, SF = hole.surf;
  const height = (x, z) => {
    let fx = (x - minX) / cell, fz = (z - minZ) / cell;
    if (fx < 0) fx = 0; if (fz < 0) fz = 0;
    if (fx > nx - 1.001) fx = nx - 1.001; if (fz > nz - 1.001) fz = nz - 1.001;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i], d = H[(j + 1) * nx + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  const normal = (x, z) => {
    const e = cell;
    const hx = height(x + e, z) - height(x - e, z);
    const hz = height(x, z + e) - height(x, z - e);
    const nxv = -hx / (2 * e), nzv = -hz / (2 * e);
    const l = Math.sqrt(nxv * nxv + 1 + nzv * nzv);
    return [nxv / l, 1 / l, nzv / l];
  };
  const surfCode = (x, z) => {
    const i = Math.round((x - minX) / cell), j = Math.round((z - minZ) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return S.ob;
    return SF[j * nx + i];
  };
  const surface = (x, z) => S_NAME[surfCode(x, z)];
  const CONE = { pine: 1, fir: 1, larch: 1 };
  const treeAt = (x, y, z) => {
    const check = (t) => {
      const dx = x - t.x, dz = z - t.z;
      const dy = y - t.y;
      if (dy < 0 || dy > t.h * 1.05) return null;
      const d = Math.hypot(dx, dz);
      if (CONE[t.kind]) {
        const crownStart = t.h * 0.22;
        if (dy > crownStart) { const rr = t.r * (1 - (dy - crownStart) / (t.h - crownStart)) * 1.1; if (d < rr) return { ...t, part: 'crown' }; }
        else if (d < 0.35) return { ...t, part: 'trunk' };
      } else if (t.kind === 'palm') {
        if (dy > t.h * 0.85 && d < t.r) return { ...t, part: 'crown' };
        if (d < 0.3) return { ...t, part: 'trunk' };
      } else if (t.kind === 'cactus' || t.kind === 'gorse') {
        if (d < t.r) return { ...t, part: t.kind === 'gorse' ? 'crown' : 'trunk' };
      } else if (t.kind === 'cypress') {
        if (dy > t.h * 0.1 && d < t.r * (1.1 - Math.abs(dy / t.h - 0.5))) return { ...t, part: 'crown' };
      } else {
        const cy = t.h * (t.kind === 'cherry' || t.kind === 'umbrella' ? 0.7 : 0.62);
        const sq = t.kind === 'cherry' || t.kind === 'umbrella' ? 1.8 : 1.2;
        if (Math.hypot(d, (dy - cy) * sq) < t.r) return { ...t, part: 'crown' };
        if (dy < cy && d < 0.4) return { ...t, part: 'trunk' };
      }
      return null;
    };
    const ix = Math.floor(x / TG), iz = Math.floor(z / TG);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l2 = tgrid.get((ix + a) + ',' + (iz + b));
      if (l2) for (const t of l2) { const c = check(t); if (c) return c; }
    }
    return null;
  };
  return { height, normal, surface, surfCode, treeAt, waterLevel: hole.waterLevel, hole: { x: hole.pin.x, z: hole.pin.z } };
}

// ── Campo de prácticas ──
export function buildRange() {
  const noise = makeNoise('range');
  const W = 220, D = 360;
  const minX = -110, minZ = -30, cell = 0.5;
  const nx = Math.ceil(W / cell) + 1, nz = Math.ceil(D / cell) + 1;
  const surf = new Uint8Array(nx * nz), height = new Float32Array(nx * nz), along = new Float32Array(nx * nz);
  const targets = [
    { d: 50, x: -8, r: 6 }, { d: 80, x: 10, r: 7 }, { d: 110, x: -14, r: 8 }, { d: 140, x: 6, r: 9 },
    { d: 170, x: -10, r: 10 }, { d: 200, x: 14, r: 11 }, { d: 240, x: -6, r: 12 },
  ];
  for (let j = 0; j < nz; j++) {
    const z = minZ + j * cell;
    for (let i = 0; i < nx; i++) {
      const x = minX + i * cell;
      const idx = j * nx + i;
      let hgt = noise.fbm(x / 120, z / 120, 3) * 1.5 + smoothstep(280, 330, z) * 12 + smoothstep(70, 105, Math.abs(x)) * 6;
      let code = S.fairway;
      if (Math.abs(x) > 70 || z > 300) code = S.rough;
      if (z < 4 && z > -6 && Math.abs(x) < 25) code = S.tee;
      for (const t of targets) {
        const d = Math.hypot(x - t.x, z - t.d) - t.r;
        if (d < 0) { code = S.green; hgt += 0.25 * smoothstep(0, -3, d); }
        else if (d < 1.2) code = S.fringe;
      }
      height[idx] = hgt; surf[idx] = code; along[idx] = z;
    }
  }
  const course = { id: 'range', name: 'Campo de prácticas', theme: 'parkland', time: 'afternoon', seed: 'range' };
  const hole = {
    course, theme: THEMES.parkland, themeKey: 'parkland', info: { number: 0, par: 0, length: 0, seed: 'range' }, par: 0, number: 0, arch: 'range',
    center: [[0, 0], [0, 300]], cum: [0, 300], pathLen: 300,
    tees: { white: { x: 0, z: 0, heading: 0, s: 0 } }, teeKey: 'white',
    green: null, pin: { x: 0, z: 140 }, bunkers: [], waters: [], trees: [], markers: [], obStakes: [],
    grid: { minX, minZ, cell, nx, nz, W, D }, surf, height, along, waterLevel: -Infinity,
    range: true, targets,
  };
  const tr = rng('range-trees');
  for (let k = 0; k < 140; k++) {
    const sd = tr.sign();
    const x = sd * tr.range(85, 108), z = tr.range(-20, 320);
    hole.trees.push({ x, z, y: 0, h: tr.range(10, 18), r: 4.5, kind: tr.pick(['oak', 'oak', 'maple', 'birch', 'pine']), rot: tr() * 6.28, tint: tr() });
  }
  for (let k = 0; k < 40; k++) {
    const x = tr.range(-100, 100), z = tr.range(330, 355);
    hole.trees.push({ x, z, y: 0, h: tr.range(12, 20), r: 5, kind: tr.pick(['oak', 'pine']), rot: tr() * 6.28, tint: tr() });
  }
  smoothField(height, nx, nz, 1);
  for (const t of hole.trees) {
    const i = Math.round((t.x - minX) / cell), j = Math.round((t.z - minZ) / cell);
    t.y = height[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
  }
  const tgrid = new Map();
  for (const t of hole.trees) {
    const k = Math.floor(t.x / 12) + ',' + Math.floor(t.z / 12);
    if (!tgrid.has(k)) tgrid.set(k, []);
    tgrid.get(k).push(t);
  }
  hole.world = makeWorld(hole, tgrid, 12);
  hole.world.hole = null;
  hole.teePos = hole.tees.white;
  hole.greenDist = () => 99;
  return hole;
}

// Distancia "juega como" (desnivel + viento simplificado)
export function playsLike(dist, dElev, headwind) {
  let d = dist - dElev * 1.0;
  const w = headwind * 3.6;
  d *= 1 + (w > 0 ? w * 0.0105 : w * 0.0055);
  return d;
}

export { BALL };
void DEG;
