// Vocabulario de la voz grabada: [lo que dice la app, (cómo se pronuncia)]
// node tools/voz/vocab.mjs → lista para el generador (id \t texto)
import { tokenize } from '../../js/voztext.js';

const P = [
  // armado y lectura
  'Lista', 'Golpea', 'Golpe recibido', 'No lo he leído', 'Repite el golpe', 'No he visto salir la bola',
  'La bola casi no se ve', 'Necesito más luz', 'He visto el palo, pero no la bola', 'La trayectoria no cuadra',
  'Solo vi la bola un instante', 'Con más luz irá mejor', 'Esa lectura es imposible', 'La descarto', 'Lectura dudosa',
  'No puedo abrir la cámara', 'No puedo usar la cámara', 'Bola movida',
  // ayudante de la cámara
  'Parece que el trípode se ha movido', 'Vuelve a dejarlo como estaba, o repite la preparación', ['Vuelve a dejarlo como estaba o repite la preparación'],
  'La cámara no da imagen', 'Pruebo otro modo', 'Está muy oscuro', 'La cámara se ha parado', 'La reinicio',
  'Coloca la bola dentro de la zona', 'Coloca la bola en su marca', 'Coloca la bola', 'Bien colocada', 'Coloca la bola en la zona marcada',
  'Bola', 'centímetros adelantada', 'centímetros retrasada', 'Atrásala', 'Adelántala hacia el objetivo',
  'Acerca la bola unos', 'Aleja la bola unos', 'centímetros hacia la cámara', 'centímetros de la cámara',
  'Preparación', 'Buscando la bola', 'Zona guardada', 'Coloca la bola dentro',
  'Arrastra el dedo sobre la imagen para marcar la zona del suelo donde pondrás la bola',
  'Todo preparado, con algún aviso', 'Puedes golpear', 'Todo perfecto', 'Bola bien colocada',
  'Empezamos, aunque hay algo que revisar', 'A jugar', 'Probando las cámaras', 'La mejor es la', 'fotogramas por segundo',
  'Trasera ultra gran angular 0,5×', ['Trasera ultra gran angular cero coma cinco'], 'Trasera principal 1×', ['Trasera principal uno'],
  'Teleobjetivo', 'Delantera (selfie)', ['Delantera'], 'Trasera automática', 'cámara',
  'Prueba de voz', 'Así sonará cada aviso', 'Voz activada', 'He corregido la dirección de salida', 'Veo muy poco recorrido de la bola', 'Aleja el trípode o usa la cámara cero coma cinco',
  // preparación
  'La cámara no envía imagen', 'La cámara va a', 'Con más luz irá a sesenta', 'La cámara va demasiado lenta',
  'Marca en la pantalla la zona donde pondrás la bola', 'La bola se ve con poca luz', 'Ilumínala un poco más',
  'El móvil está torcido', 'Endereza el trípode', 'El móvil está inclinado hacia arriba', 'El móvil está inclinado hacia abajo', 'Ponlo vertical',
  'No veo la bola', 'Colócala dentro de la zona', 'Colócala en la zona marcada', 'La bola se ve muy pequeña', 'Acerca el trípode',
  'El trípode está un poco lejos', 'Acércalo medio metro', 'El trípode está muy cerca', 'Aléjalo un poco',
  'Coloca la bola más atrás, más lejos del objetivo', 'Retrasa la bola un poco, alejándola del objetivo', 'Adelanta la bola un poco hacia el objetivo',
  'La bola está muy arriba', 'Baja un poco el móvil', 'La bola está muy abajo', 'Sube un poco el móvil',
  'Hay poco contraste', 'Pon algo oscuro detrás de la bola', 'La bola no destaca del fondo', 'Algo se mueve en la imagen', 'Revisa el trípode',
  'Empezamos', 'Todo listo', 'Recto',
  // juego
  'Hoyo', 'metros', 'yardas', 'grados', 'kilómetros por hora', 'millas', 'Carry', 'Total', 'Velocidad', 'Salida', 'Putt', 'Rodaría',
  'Quedan', 'En green', 'Antegreen', 'Búnker', 'Rough', 'Rough alto', 'Primer corte', 'Calle', 'Arena', 'a', 'A', 'Agua', 'Fuera de límites', 'Fuera',
  'Dada', 'Hoyo en uno', 'Albatros', 'Eagle', 'Birdie', 'Par', 'Bogey', 'Doble bogey', 'Triple bogey', 'más', 'coma', 'Turno de', 'Gana',
  'golpe de penalidad', 'golpe y distancia', 'Máximo de golpes', 'Recoges la bola', 'Bandera', 'Muy cerca',
  // tipos de hoyo
  'Clásico', 'Green isla', 'Sobre el lago', 'Arroyo', 'Sobre el mar', 'Barranco', 'Redan', ['Redán'], 'Biarritz', 'Ponchera', 'Meseta', 'Sello',
  'Cuesta abajo', 'Cuesta arriba', 'Dos niveles', 'Fortaleza',
  // palos
  'Driver', ['Dráiver'], 'Madera 3', 'Madera 5', 'Híbrido', 'Hierro 4', 'Hierro 5', 'Hierro 6', 'Hierro 7', 'Hierro 8', 'Hierro 9',
  'Pitching', ['Píching'], 'Gap 50°', ['Gap cincuenta'], 'Sand 56°', ['Sand cincuenta y seis'], 'Lob 60°', ['Lob sesenta'], 'Putter', ['Páter'],
];

export function entries() {
  const out = []; const seen = new Set();
  const add = (app, tts) => {
    const key = tokenize(app).map((x) => x.w).join(' ');
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ key, tts: tts || app });
  };
  for (let i = 0; i < P.length; i++) {
    const e = P[i];
    if (Array.isArray(e)) continue; // pronunciación del anterior
    const next = P[i + 1];
    add(e, Array.isArray(next) && next.length === 1 ? next[0] : null);
  }
  // pronunciaciones alternativas sin texto propio: "Vuelve a dejarlo… o repite" sin coma
  add('Vuelve a dejarlo como estaba o repite la preparación');
  // números
  for (let n = 0; n <= 400; n++) add(String(n), String(n));
  for (const n of [450, 500, 600, 700, 800, 900, 1000]) add(String(n), String(n));
  return out;
}

if (process.argv[1] && process.argv[1].endsWith('vocab.mjs')) {
  const E = entries();
  console.log(E.map((e, i) => `v${String(i).padStart(4, '0')}\t${e.tts}`).join('\n'));
}
