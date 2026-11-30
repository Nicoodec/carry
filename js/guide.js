// ─────────────────────────────────────────────────────────────
//  CARRY · Cómo usar (guía ilustrada dentro de la app)
// ─────────────────────────────────────────────────────────────
import { h } from './util.js';
import { icon } from './ui.js';

// ── Ilustraciones (SVG) ──
const F = 'font-family="-apple-system,system-ui,sans-serif"';
const SVG = {
  // Vista cenital del montaje
  setupTop: `<svg viewBox="0 0 360 230" xmlns="http://www.w3.org/2000/svg">
    <rect width="360" height="230" rx="18" fill="#0d1b13"/>
    <rect x="0" y="0" width="360" height="230" rx="18" fill="url(#g1)"/>
    <defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16331f"/><stop offset="1" stop-color="#0b1a10"/></linearGradient>
    <marker id="ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#ffb020"/></marker></defs>
    <rect x="300" y="20" width="44" height="190" rx="6" fill="#1f2a26" stroke="#3a4a44"/>
    <text x="322" y="120" fill="#9aa6a2" font-size="11" ${F} text-anchor="middle" transform="rotate(90 322 120)">RED / OBJETIVO</text>
    <line x1="40" y1="92" x2="292" y2="92" stroke="#ffb020" stroke-width="2.5" stroke-dasharray="7 6" marker-end="url(#ar)"/>
    <text x="250" y="84" fill="#ffb020" font-size="11" ${F} text-anchor="end">línea de juego</text>
    <rect x="120" y="70" width="44" height="44" rx="5" fill="#2e6a34" stroke="#4f9a55"/>
    <circle cx="142" cy="92" r="6" fill="#fff"/>
    <ellipse cx="128" cy="40" rx="7" ry="11" fill="#e8e8e8"/><ellipse cx="156" cy="40" rx="7" ry="11" fill="#e8e8e8"/>
    <ellipse cx="142" cy="48" rx="30" ry="11" fill="#ff7a3d"/>
    <circle cx="142" cy="50" r="10" fill="#f4f4f4"/>
    <path d="M134 56 Q142 66 150 56 Z" fill="#dcdcdc"/>
    <line x1="142" y1="58" x2="142" y2="84" stroke="#cfd6d3" stroke-width="2.5"/>
    <text x="172" y="40" fill="#cfe0ea" font-size="11" ${F}>tú (de cara a la cámara)</text>
    <rect x="128" y="186" width="28" height="16" rx="4" fill="#ff5a1f"/>
    <circle cx="142" cy="186" r="3" fill="#111"/>
    <path d="M142 186 L60 104 M142 186 L224 104" stroke="rgba(255,90,31,0.45)" stroke-width="1.5"/>
    <line x1="112" y1="98" x2="112" y2="186" stroke="#fff" stroke-width="1.2" stroke-dasharray="3 4"/>
    <text x="106" y="150" fill="#fff" font-size="12" font-weight="700" ${F} text-anchor="end">1,5–2,5 m</text>
    <text x="164" y="200" fill="#ffd2c0" font-size="11" ${F}>iPhone en trípode, en horizontal</text>
    <text x="18" y="222" fill="#9aa6a2" font-size="10" ${F}>Vista desde arriba</text>
  </svg>`,
  // Vista lateral: altura y nivel
  setupSide: `<svg viewBox="0 0 360 170" xmlns="http://www.w3.org/2000/svg">
    <rect width="360" height="170" rx="18" fill="#0f1a14"/>
    <rect x="0" y="128" width="360" height="42" fill="#2c5f33"/>
    <circle cx="250" cy="122" r="6" fill="#fff"/>
    <g stroke="#9aa6a2" stroke-width="3"><line x1="90" y1="128" x2="70" y2="162"/><line x1="90" y1="128" x2="110" y2="162"/><line x1="90" y1="128" x2="90" y2="100"/></g>
    <rect x="80" y="74" width="20" height="30" rx="3" fill="#ff5a1f"/>
    <circle cx="96" cy="89" r="2.6" fill="#111"/>
    <line x1="100" y1="89" x2="244" y2="120" stroke="#ffb020" stroke-width="1.5" stroke-dasharray="5 5"/>
    <text x="120" y="66" fill="#fff" font-size="12" font-weight="700" ${F}>cámara a 30–60 cm del suelo</text>
    <text x="120" y="82" fill="#9aa6a2" font-size="11" ${F}>recta (sin inclinar): la app te avisa</text>
    <text x="232" y="150" fill="#fff" font-size="11" ${F}>bola</text>
  </svg>`,
  // Lo que ve la cámara
  frame: `<svg viewBox="0 0 360 200" xmlns="http://www.w3.org/2000/svg">
    <rect width="360" height="200" rx="16" fill="#0b0f0e"/>
    <rect x="14" y="14" width="332" height="172" rx="10" fill="#26302c"/>
    <rect x="14" y="120" width="332" height="66" fill="#3f7a39"/>
    <rect x="58" y="96" width="100" height="84" rx="6" fill="none" stroke="#fff" stroke-width="1.6" stroke-dasharray="6 5"/>
    <g fill="#1b1f26"><circle cx="112" cy="52" r="13"/><rect x="94" y="64" width="36" height="58" rx="8"/><rect x="92" y="120" width="10" height="34"/><rect x="122" y="120" width="10" height="34"/></g>
    <circle cx="120" cy="160" r="6" fill="#fff"/>
    <circle cx="120" cy="160" r="12" fill="none" stroke="#3ddc84" stroke-width="2.5"/>
    <path d="M128 156 Q220 60 330 40" stroke="#3ddc84" stroke-width="2" fill="none" stroke-dasharray="6 6"/>
    <text x="210" y="112" fill="#3ddc84" font-size="12" font-weight="700" ${F}>el vuelo cruza la imagen</text>
    <text x="60" y="92" fill="#fff" font-size="10" ${F}>zona de la bola</text>
    <text x="20" y="30" fill="#9aa6a2" font-size="10" ${F}>Lo que ve el iPhone (diestro: la bola sale hacia la derecha)</text>
  </svg>`,
  // Antes de cada tiro
  coach: `<svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg">
    <rect width="360" height="150" rx="16" fill="#0b0f0e"/>
    <rect x="20" y="18" width="150" height="54" rx="12" fill="rgba(0,0,0,0.4)" stroke="#ffb020" stroke-width="2"/>
    <text x="95" y="42" fill="#ffb020" font-size="13" font-weight="900" ${F} text-anchor="middle">ATRASA LA BOLA 8 cm</text>
    <text x="95" y="60" fill="#fff" font-size="10" ${F} text-anchor="middle">“Bola 8 centímetros adelantada”</text>
    <rect x="190" y="18" width="150" height="54" rx="12" fill="rgba(0,0,0,0.4)" stroke="#3ddc84" stroke-width="2"/>
    <text x="265" y="42" fill="#3ddc84" font-size="14" font-weight="900" ${F} text-anchor="middle">LISTO · GOLPEA</text>
    <text x="265" y="60" fill="#fff" font-size="10" ${F} text-anchor="middle">pitido + “Bien colocada”</text>
    <path d="M172 45 L188 45" stroke="#fff" stroke-width="2"/><path d="M184 40 L190 45 L184 50" fill="none" stroke="#fff" stroke-width="2"/>
    <circle cx="70" cy="112" r="7" fill="#fff"/><circle cx="110" cy="112" r="11" fill="none" stroke="#4aa3ff" stroke-width="2" stroke-dasharray="4 3"/>
    <path d="M78 112 L96 112" stroke="#ffb020" stroke-width="2"/>
    <text x="130" y="108" fill="#cfe0ea" font-size="11" ${F}>marca guardada (azul): pon la bola dentro</text>
    <text x="130" y="124" fill="#9aa6a2" font-size="10" ${F}>Recolocarla con la mano no cuenta como golpe</text>
  </svg>`,
  // Pantalla de juego
  hud: `<svg viewBox="0 0 360 200" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb2df"/><stop offset="1" stop-color="#d8e8f2"/></linearGradient></defs>
    <rect width="360" height="200" rx="16" fill="url(#sk)"/>
    <path d="M0 110 Q90 96 180 104 T360 100 V200 H0Z" fill="#3e8a3c"/>
    <ellipse cx="200" cy="112" rx="40" ry="8" fill="#5cb550"/>
    <line x1="208" y1="112" x2="208" y2="84" stroke="#fff" stroke-width="2"/><path d="M208 84 L222 88 L208 92Z" fill="#e0262b"/>
    <line x1="180" y1="186" x2="200" y2="114" stroke="#fff" stroke-dasharray="3 5" stroke-width="2"/>
    <circle cx="180" cy="188" r="4" fill="#fff"/>
    <g ${F} font-size="9">
      <rect x="10" y="10" width="86" height="34" rx="8" fill="rgba(10,14,12,0.75)"/><text x="18" y="24" fill="#9aa6a2">HOYO 7 · PAR 3</text><text x="18" y="38" fill="#fff" font-weight="700">● Ana · golpe 1</text>
      <rect x="10" y="50" width="86" height="40" rx="8" fill="rgba(10,14,12,0.75)"/><text x="18" y="64" fill="#9aa6a2">A bandera</text><text x="18" y="83" fill="#fff" font-size="16" font-weight="800">132 m</text>
      <rect x="290" y="10" width="60" height="32" rx="8" fill="rgba(10,14,12,0.75)"/><text x="298" y="30" fill="#4aa3ff" font-weight="700">↙ 9 km/h</text>
      <rect x="128" y="10" width="104" height="34" rx="10" fill="rgba(0,0,0,0.45)" stroke="#3ddc84"/><text x="180" y="25" fill="#3ddc84" font-weight="900" text-anchor="middle">LISTO · GOLPEA</text><text x="180" y="38" fill="#fff" text-anchor="middle">Hierro 8 · 128 m</text>
      <rect x="10" y="160" width="80" height="30" rx="8" fill="rgba(10,14,12,0.75)"/><text x="50" y="179" fill="#fff" font-weight="800" text-anchor="middle">‹ Hierro 8 ›</text>
      <rect x="10" y="98" width="34" height="56" rx="7" fill="rgba(10,14,12,0.75)"/><text x="27" y="130" fill="#9aa6a2" text-anchor="middle">mapa</text>
      <rect x="290" y="160" width="60" height="30" rx="8" fill="rgba(10,14,12,0.75)"/><text x="320" y="179" fill="#fff" text-anchor="middle">👁 ▦ ···</text>
    </g>
    <path d="M240 150 L300 150" stroke="#fff" stroke-width="2"/><path d="M296 145 L302 150 L296 155" fill="none" stroke="#fff" stroke-width="2"/><path d="M244 145 L238 150 L244 155" fill="none" stroke="#fff" stroke-width="2"/>
    <text x="270" y="142" fill="#fff" font-size="10" ${F} text-anchor="middle">arrastra para apuntar</text>
  </svg>`,
};

const STEP = (n, title, body, art) => h('section', { class: 'gd-step' },
  h('div', { class: 'gd-num' }, n),
  h('div', { class: 'gd-content' }, h('h3', {}, title), art ? h('div', { class: 'gd-art', html: art }) : null, ...[].concat(body)));
const P = (...k) => h('p', {}, ...k);
const LI = (...items) => h('ul', {}, ...items.map((i) => h('li', {}, ...[].concat(i))));
const B = (t) => h('b', {}, t);
const TIP = (t) => h('div', { class: 'gd-tip' }, t);

export function renderGuide(el, nav, back = 'home') {
  el.innerHTML = '';
  const toc = [
    ['instalar', 'Instalar en el iPhone'], ['tripode', 'Colocar el trípode'], ['preparar', 'Preparar la cámara (1ª vez)'],
    ['tiro', 'Antes de cada tiro'], ['jugar', 'Jugar un campo'], ['amigos', 'Con amigos'], ['lm', 'Launch Monitor y prácticas'],
    ['datos', 'Qué mide la app'], ['problemas', 'Si algo falla'],
  ];
  const go = (id) => el.querySelector('#gd-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const sec = (id, ...kids) => h('div', { id: 'gd-' + id, class: 'gd-sec' }, ...kids);
  el.append(h('div', { class: 'scroll guide-page' },
    h('div', { class: 'topbar' }, h('button', { class: 'btn icon', onclick: () => nav(back) }, icon('back')), h('h2', {}, 'Cómo usar CARRY')),
    h('p', { class: 'gd-lead' }, 'Golpeas bolas de verdad delante del iPhone (contra una red o en un campo de prácticas) y cada golpe se juega en un campo par 3 en 3D. El iPhone mide la bola, te guía por voz y el green se resuelve solo.'),
    h('div', { class: 'gd-toc' }, ...toc.map(([id, t], i) => h('button', { class: 'chip', onclick: () => go(id) }, `${i + 1}. ${t}`))),

    sec('instalar',
      STEP(1, 'Instalar en el iPhone', [
        LI(['Abre la dirección de la app en ', B('Safari'), ' (no en Chrome).'],
          ['Pulsa ', B('Compartir'), ' (cuadrado con flecha) › ', B('Añadir a pantalla de inicio'), '.'],
          ['Ábrela siempre desde el icono de ', B('CARRY'), ': pantalla completa y funciona sin conexión.'],
          ['Cuando pida ', B('cámara'), ' y ', B('movimiento'), ', pulsa Permitir. Para que no pregunte cada vez: Ajustes › Apps › Safari › Cámara › Permitir.']),
        TIP('Sube el volumen: la app te habla. El interruptor de silencio apaga los efectos, la voz normalmente sigue sonando.'),
      ])),

    sec('tripode',
      STEP(2, 'Colocar el trípode', [
        P('El iPhone va ', B('delante de ti, mirándote'), ', perpendicular a la línea de juego. Siempre en el mismo sitio: la app lo recuerda.'),
        h('div', { class: 'gd-art', html: SVG.setupTop }),
        h('div', { class: 'gd-art', html: SVG.setupSide }),
        LI(['Distancia: ', B('1,5 a 2,5 m'), ' de la bola.'],
          ['Altura: la cámara a ', B('30–60 cm'), ' del suelo, el móvil ', B('en horizontal'), ' y recto.'],
          ['Fondo ', B('oscuro'), ' detrás de la bola (hierba, red, pared) y ', B('mucha luz'), '. Evita el sol de frente a la cámara.'],
          ['La bola en el ', B('primer tercio'), ' de la imagen, del lado contrario al objetivo, para que el vuelo cruce la pantalla.']),
        h('div', { class: 'gd-art', html: SVG.frame }),
        TIP('¿Qué cámara? La trasera 0,5× es la más precisa (la pantalla mira hacia la red, pero la voz te canta todo). La delantera te deja ver el campo mientras golpeas. La app prueba ambas y te recomienda la mejor.'),
      ])),

    sec('preparar',
      STEP(3, 'Preparar la cámara (solo la primera vez)', [
        LI(['En el inicio pulsa ', B('Preparar cámara y trípode'), '.'],
          ['La app abre cada cámara, mide sus ', B('fotogramas por segundo reales'), ' y recomienda la mejor. Pulsa ', B('Usar (recomendada)'), '.'],
          [B('Dibuja la zona de golpeo'), ': arrastra el dedo sobre la imagen marcando un rectángulo en el suelo donde pondrás la bola. ', B('La app solo busca la bola ahí dentro'), ', así no confunde zapatillas, ramas ni otras bolas. Déjala algo más grande que la bola, pero sin tus pies dentro.'],
          ['Coloca la bola dentro de la zona verde. Una lista se va poniendo en verde y la voz te dice qué corregir: ', B('luz, nivel del móvil, distancia del trípode, posición de la bola, contraste y estabilidad'), '.'],
          [B('Prueba la mano'), ': levanta la mano dentro del ', B('recuadro azul'), ' (encima de la cabeza o a un lado). Cuando la detecta lo dice. Si el recuadro no te va bien, pulsa ', B('Zona de la mano'), ' y dibújalo donde quieras.'],
          ['Cuando todo está bien dice ', B('“Todo perfecto”'), ' y empieza sola tras una cuenta atrás.']),
        P('Se guardan la cámara, ', B('la zona de golpeo'), ', ', B('la marca de la bola'), ' y una foto de la escena. Si mueves el trípode, repite este paso. Para cambiar la zona: Preparación › ', B('Zona ✓ · cambiar'), '.'),
        TIP('¿Coge la zapatilla o una rama como si fuera la bola? Haz la zona más pequeña, solo alrededor del sitio de la bola. Fuera del rectángulo verde la app no mira.'),
      ])),

    sec('tiro',
      STEP(4, 'Antes de cada tiro (automático)', [
        h('div', { class: 'gd-art', html: SVG.coach }),
        LI(['Coloca la bola dentro de la ', B('zona verde'), '. Cuando la ve, el cartel dice ', B('LEVANTA LA MANO ✋'), '.'],
          [B('Levanta la mano'), ' dentro del ', B('recuadro azul'), ': pitido + ', B('“Armado. Hierro 7, a 140 metros. Golpea”'), '. Solo ahora la app lee el golpe.'],
          ['Mientras no esté armado, ', B('mover la bola, colocarla con el palo o pasar el pie no cuenta nunca'), ' como golpe.'],
          ['Golpea. El golfista hace el swing en pantalla y la bola sale con tu velocidad y ángulo reales. Para el siguiente: bola nueva y mano arriba otra vez.'],
          ['Si el trípode se ha movido o falta luz, también te lo dice.']),
        TIP('El palo lo elige el caddie según la distancia y te lo dice al armar: golpea con ese o cámbialo con ‹ › abajo a la izquierda antes de armar.'),
        TIP('Si la app no está segura de un golpe, NO se lo inventa: dice “No lo he leído, repite”, no cuenta el golpe y vuelves a tirar.'),
      ])),

    sec('jugar',
      STEP(5, 'Jugar un campo', [
        P('Inicio › ', B('Jugar campo par 3'), ' › elige uno de los 12 campos.'),
        LI([B('Hoyos'), ': 18, ida, vuelta o uno suelto.'], [B('Barras'), ': de negras (más largo) a rojas.'], [B('Viento'), ', ', B('velocidad de green'), ' y ', B('en el green'), ': putts automáticos (según la distancia) o gimme (1 putt).'], [B('Cómo juegas'), ': bola real con la cámara (lo normal), swing en pantalla o datos manuales.']),
        h('div', { class: 'gd-art', html: SVG.hud }),
        LI([B('Apuntar'), ': arrastra el dedo a izquierda/derecha sobre el campo, o toca un punto del mapa.'],
          [B('👁'), ' cambia la vista; ', B('▦'), ' la tarjeta; ', B('···'), ' el menú (repetición, mulligan, cámara, ver la última lectura, salir).'],
          ['Al llegar al green, ', B('los putts se juegan solos'), '. No hace falta patear.'],
          ['Agua: +1 golpe y la bola se dropa donde cruzó. Fuera de límites: golpe y distancia.']),
      ])),

    sec('amigos',
      STEP(6, 'Con amigos (hasta 4)', [
        LI(['Al elegir campo añade los nombres. Cada uno tiene su color.'],
          ['Turnos como en un campo real: sale primero quien tiene el honor y después juega el que está ', B('más lejos'), ' de la bandera.'],
          ['Modo ', B('Más cerca de bandera'), ': un golpe por hoyo; 1 punto al que la deja más cerca, 3 por un hoyo en uno.']),
      ])),

    sec('lm',
      STEP(7, 'Launch Monitor y campo de prácticas', [
        LI([B('Launch Monitor'), ': datos de cada bola (velocidad, salida, carry, total, altura, spin estimado), sesión con promedios por palo, trayectorias y exportación a CSV. Elige el palo arriba.'],
          [B('Slow-mo'), ' (lo más preciso): graba el golpe con la app Cámara en cámara lenta 240 fps desde el trípode y analízalo en ', B('Slow-mo'), '.'],
          [B('Campo de prácticas 3D'), ': dianas de 50 a 240 m con trazador y dispersión.']),
      ])),

    sec('datos',
      STEP(8, 'Qué mide la app', [
        h('div', { class: 'gd-table' },
          h('div', {}, h('b', {}, 'Medido por la cámara'), h('span', {}, 'Velocidad de bola y ángulo de salida.')),
          h('div', {}, h('b', {}, 'Estimado (~)'), h('span', {}, 'Spin, velocidad de palo, smash y dirección izquierda/derecha (con una cámara de frente la dirección no se puede medir bien; por defecto sale hacia donde apuntas).')),
          h('div', {}, h('b', {}, 'Calculado'), h('span', {}, 'Carry, total, altura, caída y rodada con física real: aire, viento, altitud del campo, botes y pendientes.'))),
      ])),

    sec('problemas',
      STEP(9, 'Si algo falla', [
        h('div', { class: 'gd-faq' },
          ...[
            ['No lee el golpe', 'Más luz, fondo oscuro detrás de la bola y la bola en el primer tercio de la imagen. En ··· › “Ver última lectura de la cámara” verás exactamente qué vio el iPhone.'],
            ['Dice “No lo he leído, repite”', 'La app solo acepta un golpe si ve la bola en vuelo al menos dos veces en línea recta y con una velocidad posible. Si no, lo descarta en vez de inventarse la distancia. Más luz (el iPhone sube a 60 fps), cámara trasera 0,5× y la bola en el primer tercio de la imagen.'],
            ['No se arma al levantar la mano', 'Mira el recuadro azul en la pantalla: la mano tiene que entrar bien dentro. Puedes moverlo en la preparación con “Zona de la mano”, o en Ajustes › Armar cada golpe elegir “Automático” (se arma con la bola quieta un segundo).'],
            ['Una distancia sale mal', 'Ajustes › Diagnóstico de cámara › “Enviar golpes grabados”. Se guardan los fotogramas de tus últimos 30 golpes: mándame el archivo .carryrec y afino la lectura con tus golpes reales.'],
            ['La pantalla se apaga sola', 'CARRY pide mantenerla encendida (toca la pantalla una vez al empezar). Si aun así se apaga: Ajustes › Pantalla y brillo › Bloqueo automático › Nunca mientras juegas.'],
            ['Quiero mandarte un fallo', 'Ajustes › Diagnóstico de cámara › Copiar informe, y pégalo en el chat.'],
            ['Dice que el trípode se ha movido', 'Déjalo como estaba o repite “Preparar cámara y trípode” para guardar la nueva posición.'],
            ['La cámara va a 30 fps', 'Pulsa “Elegir cámara” en la preparación y usa la trasera 0,5×.'],
            ['No pide permiso de cámara', 'Ajustes › Apps › Safari › Cámara › Permitir, y abre la app desde el icono.'],
            ['No se oye la voz', 'Sube el volumen y quita el modo silencio. Comprueba que “Voz con los resultados” está activado en Ajustes.'],
            ['Las distancias no cuadran', 'En Ajustes pon tu velocidad de swing, temperatura y firmeza del campo. Recuerda que los campos de montaña están en altura: la bola vuela más.'],
          ].map(([q, a]) => h('details', {}, h('summary', {}, q), h('p', {}, a)))),
      ])),

    h('button', { class: 'btn primary block mt', style: 'height:52px', onclick: () => nav('setup') }, 'Preparar cámara y trípode ahora'),
    h('button', { class: 'btn block mt', onclick: () => nav(back) }, 'Volver'),
  ));
}
