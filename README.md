# CARRY · Launch Monitor + Simulador par 3 (iPhone 17 Pro)

Aplicación web instalable (PWA) que se abre a pantalla completa desde el icono del iPhone, igual que una app nativa, y funciona sin conexión tras la primera carga. No necesita Mac, Xcode ni App Store.

## Qué incluye

**1. Launch Monitor por cámara**
- Pon el iPhone en un trípode, en **vista frontal** (perpendicular a la línea de juego), a 1,5–2,5 m de la bola, en horizontal y con la lente **0,5×**.
- La app detecta la bola, mide su tamaño (42,67 mm) para saber cuántos mm hay por píxel y, al impactar, sigue su estela en los fotogramas siguientes.
- **Mide:** velocidad de bola y ángulo de salida.
- **Estima (marcado con ~):** spin, velocidad de palo, smash y dirección, a partir del palo elegido (modelo D-plane calibrado con promedios reales).
- **Calcula** con el motor físico: carry, total, altura, ángulo de caída y tiempo de vuelo.
- Nivel de burbuja en pantalla (acelerómetro), voz que te canta los resultados, sesión con promedios por palo, dispersión y exportación a CSV.
- **Modo Slow-mo (el más preciso):** graba el golpe con la app Cámara en *Cámara lenta 240 fps* y analízalo fotograma a fotograma (automático o marcando la bola a mano).

**2. Jugar los campos par 3 con bola real** (el modo principal, sin driver)
- Golpeas bolas de verdad (contra una red o en un campo de prácticas) delante del iPhone en el trípode, y cada golpe se juega en el hoyo virtual: la bola 3D sale con tu velocidad y tu ángulo reales.
- **Cámara frontal** (por defecto): la pantalla mira hacia ti, así que ves el campo mientras te preparas. **Trasera 0,5×**: más precisa; la voz te canta el resultado y la distancia que queda.
- Manos libres: cartel grande *COLOCA LA BOLA → LISTO · GOLPEA* (con pitido), **palo deducido automáticamente** por el ángulo de salida, y voz con carry, lie y distancia restante.
- Putts: pateas una bola real (se mide la velocidad), o en pantalla, o automáticos según la distancia.
- Dirección izquierda/derecha: con una sola cámara frontal no se puede medir con fiabilidad, así que por defecto la bola sale recta hacia donde apuntas en pantalla (arrastra para apuntar). Hay un modo "Estimada" experimental.

**Los campos** — 12 campos de 18 hoyos (par 54), 216 hoyos en total, cada uno con su ambientación y hora del día:
Valle del Roble (parkland, mediodía) · Robledal de Otoño (arces rojos, hora dorada) · Lagos Escondidos (agua en casi todo) ·
Acantilados del Norte (links sobre el mar, nublado) · Brezal Real (brezo morado, niebla matinal) · Sierra de los Pinos (1400 m) ·
Glaciar Alpino (1850 m, alerces dorados y picos nevados) · Oasis de las Dunas (desierto, greens isla) · Cañón Rojo (roca roja al atardecer) ·
Isla Volcánica (arena negra, palmeras, carries sobre el océano) · Jardín del Cerezo (cerezos en flor y estanques) · El Pitch & Putt (40–95 m).

Cada hoyo tiene un **tipo de arquitectura clásica de par 3**: green isla, sobre el lago, arroyo, sobre el mar, barranco, redan,
biarritz, ponchera, meseta, sello, cuesta abajo/arriba, dos niveles y fortaleza de arena. La altitud del campo cambia cuánto vuela la bola.

**En el green no hace falta patear**: por defecto los putts se juegan solos según la distancia (estadística real de embocar) con dada
desde 1,5 m; también hay modo *Gimme* (siempre 1 putt al llegar al green) o patear en pantalla.

**Partidas con amigos**
- Hasta 4 jugadores por turnos con la misma cámara: el que tiene el honor sale primero y después juega el que está más lejos de la bandera, como en un campo real. Cada jugador tiene su color y su bola marcada en el hoyo.
- **Stroke play** (tarjeta y clasificación) o **Más cerca de bandera**: un golpe por hoyo; 1 punto para el que la deja más cerca, 3 por un hoyo en uno.
- Cámara automática de TV detrás del green en los golpes de aproximación, **repetición** de cada golpe y celebración con confeti y fuegos artificiales en birdies, victorias y hoyos en uno.
- **Récords**: hoyos en uno (con jugador, hoyo, distancia y palo), mejores vueltas por campo y contador de eagles, birdies y pares.
- **Ver última lectura de la cámara** (menú ···): muestra los fotogramas que vio el iPhone con la bola y la trayectoria detectada, para ajustar luz y colocación.

**3. Campo de prácticas 3D** con dianas de 50 a 240 m, trazador y dispersión por palo.

## Cómo tenerla en tu iPhone (paso a paso)

La app es una web instalable: se sube una vez a internet con HTTPS (la cámara del iPhone solo funciona así) y se añade a la pantalla de inicio. A partir de ahí se abre como una app y funciona sin conexión.

### 1. Subirla (gratis, 5 minutos, desde el PC)
**GitHub Pages (recomendado, permanente):**
1. Crea una cuenta en https://github.com (gratis).
2. Pulsa **New repository**, ponle un nombre (por ejemplo `carry`), márcalo **Public** y créalo.
3. En la página del repositorio: **Add file › Upload files**, arrastra TODO el contenido de esta carpeta (index.html, css, js, icons, manifest.webmanifest, sw.js…) y pulsa **Commit changes**.
4. Ve a **Settings › Pages**, en *Branch* elige `main` y `/ (root)`, y pulsa **Save**.
5. En 1–2 minutos tendrás la dirección `https://TU_USUARIO.github.io/carry/`.

**Netlify Drop (alternativa):** entra en https://app.netlify.com/drop, crea cuenta y arrastra la carpeta entera.

### 2. Instalarla en el iPhone
1. Abre esa dirección en **Safari** (no en Chrome).
2. Botón **Compartir** › **Añadir a pantalla de inicio** › **Añadir**.
3. Abre **CARRY** desde el icono.

### 3. Permisos (una vez)
- Cuando pida **cámara** y **movimiento**, pulsa **Permitir**.
- Para que no lo pregunte cada vez: **Ajustes › Apps › Safari › Cámara › Permitir**.
- Sube el volumen. El interruptor de silencio apaga los efectos de sonido; la voz suele seguir sonando.

### 4. Preparar el trípode (solo la primera vez o si lo mueves)
En el inicio pulsa **Preparar cámara y trípode**:
1. La app prueba todas las cámaras del iPhone, mide sus fotogramas por segundo reales y recomienda la mejor (normalmente la trasera 0,5× a 60 fps). Si prefieres ver la pantalla mientras golpeas, elige la prioridad "Ver la pantalla" (usa la delantera).
2. Coloca la bola. La voz te guía hasta que todo está en verde: luz, nivel del móvil, distancia del trípode (calculada por el tamaño de la bola), posición de la bola en la imagen, contraste con el fondo y estabilidad.
3. Cuando todo está bien dice "Todo perfecto" y empieza sola. La cámara elegida y la zona de la bola quedan guardadas: las siguientes veces solo tienes que poner la bola en su sitio.

Antes de cada partida se repite esa comprobación rápida (puedes empezar sin esperar con **Empezar**).

### 5. Antes de cada tiro (automático, sin tocar el móvil)
Como el trípode siempre está en el mismo sitio, la bola tiene su **marca** guardada. Antes de cada golpe la app compara la bola con esa marca y te lo dice en grande y por voz, en centímetros reales: "Bola 9 centímetros adelantada. Atrásala", "Acerca la bola unos 15 centímetros hacia la cámara"… Cuando está bien suena un pitido y dice **"Bien colocada. Golpea"**.
También vigila que el **trípode no se haya movido** (compara la escena con la guardada) y que haya **luz suficiente**. Recolocar la bola con la mano no cuenta como golpe.

## Consejos para que la cámara lea bien
- Mucha luz (exterior o focos), bola blanca sobre fondo oscuro (hierba, red oscura).
- Teléfono a la altura de la bola, horizontal y nivelado (burbuja verde).
- Bola en el primer tercio del encuadre, del lado contrario al objetivo, para que cruce media pantalla.
- Toca la bola en pantalla para fijarla; cuando el indicador esté verde, golpea.
- Safari limita la cámara en directo a ~60 fps: lee bien hierros y wedges. Para máxima precisión usa el modo **Slow-mo**.
- Si eres zurdo o pones el trípode al otro lado, cambia "Dirección de salida en la imagen" en los ajustes de la cámara.

## Probarla en el PC
```
python tools/serve.py
```
y abre http://localhost:8080 (en el PC la cámara también funciona en localhost).

## Estructura
- `js/physics.js` — vuelo, bote y rodada (calibrado con promedios reales de carry/altura/caída).
- `js/clubs.js` — palos, modelo de impacto D-plane, estimación de spin.
- `js/course.js` — generador de campos y hoyos (rejillas de altura y superficie).
- `js/render3d.js` — render 3D con Three.js (cielo físico, agua, árboles, sombras, trazador).
- `js/tracker.js` — detección de bola, impacto y trayectoria en vídeo (en directo y slow-mo).
- `js/lm.js`, `js/play.js`, `js/app.js` — pantallas.
- `tools/` — scripts de calibración y pruebas (no se usan en la app).
