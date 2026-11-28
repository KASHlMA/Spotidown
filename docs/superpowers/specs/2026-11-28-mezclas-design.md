# Mezclas entre canciones (estilo DJ) — diseño

Fecha: 2026-11-28 · Aplica a escritorio (Electron) y celular (Capacitor): el código vive en `renderer.js`.

## Para qué

Que al terminar una canción la siguiente entre mezclada, como un DJ, en lugar de un corte con silencio.
Se probó en el celular con un prototipo (ver "Lo que enseñaron las pruebas") y al usuario le gustaron
las mezclas de banda/corridos y la combinación "mezcla larga cuando no chocan voces / corte en el golpe
cuando sí".

## Metas

- Toda transición automática (se acabó la canción y sigue otra) se mezcla, en cualquier lista: playlist,
  álbum, me gusta, búsqueda, radio, aleatorio, y en los bloques de DJ Nat.
- **Siempre intenta mezclar**: nunca se queda sin transición porque "no le dio tiempo" de analizar.
- La canción nueva **siempre entra subiendo de volumen** (nunca de golpe).
- **Nunca se oyen dos voces encimadas.**
- Con DJ Nat los bloques son más elaborados: ordena las canciones para que combinen.

## No metas

- Separar voces de la música (stems). Se descartó: muy pesado y deja voz "fantasma".
- Mezclar entre bloques de Nat: entre bloques sigue hablando ella como hoy.
- Cambiar el tono (pitch) de las canciones.

## Anti-metas (sería un fracaso aunque "funcione")

- Que se oigan dos voces cantando al mismo tiempo.
- Golpes desfasados durante una mezcla larga (se oye "doble").
- Que la nueva entre de golpe a todo volumen.
- Que la mezcla caiga en la parte final donde sólo hablan / ya no hay música.
- Que la tuba (bajos) de la nueva choque con los acordes de la que se va.
- Que la app se trabe o el sonido se corte por analizar.

## Lo que enseñaron las pruebas (prototipo en el celular)

- Crossfade simple: no combina (ritmos distintos). → hay que empatar ritmo.
- Mezcla larga tipo Spotify (16 compases) con reggaetón: las voces se enciman y "no se entiende nada".
  → mezclar sólo en huecos sin voz.
- Subida lineal / entrada a volumen completo: se siente "de golpe". → subida pareja en decibeles.
- Canciones que terminan hablando (p. ej. "Party", ~25 s sin golpe): la mezcla caía ahí. → detectar el
  fin del **golpe**, no del sonido.
- Banda/corridos: excelentes (intros y finales instrumentales largos). Detalle: al entrar la tuba de la
  nueva, la vieja "la cagó" un poco → tono compatible + sacar más rápido a la vieja tras el cambio de bajos.
- Sincronía lograda con "mano en el disco" (ajuste fino continuo de velocidad): 2–9 ms de error promedio.
- Análisis de ritmo en el celular: 1–2 s por canción completa.

## Enfoques considerados

| | Enfoque | Pros | Contras | Decisión |
|---|---|---|---|---|
| A | Mezcla larga sólo donde no chocan voces (ritmo empatado, cambio de bajos) | suena a DJ, sin voces encimadas | con reggaetón/hip hop casi siempre cantan hasta el final → pocos huecos | ✅ cuando hay hueco |
| B | Quitar la voz de la que se va (stems) | mezclas largas siempre | horas de proceso, voz fantasma | ❌ |
| C | Corte en el golpe: la vieja se aleja con filtro + eco, la nueva sube debajo y cae completa en el golpe | nunca enciman voces, rápido | menos "mezcla" | ✅ cuando no hay hueco |
| — | Transición suave sin empatar golpes | funciona sin análisis | no es DJ | ✅ sólo de respaldo |

Elegido por el usuario: **A + C** (y el respaldo), en toda la app; Nat ordena sus bloques para que salgan más A.

## Cómo funciona

### 1. Análisis de cada canción (en el celular y en la compu)

Se mide sólo lo necesario para mezclar, se guarda por canción (clave: `songKey` de `song-key.mjs`, igual que
`audio-features.json`) y no se repite:

- **Ritmo**: BPM y rejilla de golpes **local** al principio (primeros ~30 s con golpe) y al final (últimos
  ~30 s con golpe). Error requerido < ~0.3 %. Método probado: envolvente de golpes (energía de bajos <180 Hz +
  banda completa, 11 025 Hz, hop 64), autocorrelación 70–180 BPM y búsqueda fina de periodo (±5 %, pasos de
  0.05 %) y fase por tramo, probando ×½ y ×2.
- **Confiable o no**: el ritmo del inicio y del final deben coincidir (doblando a 85–170) con <1 %; si no
  (batería en vivo, cambios de tiempo — p. ej. "We Are Young", "I Wanna Be Yours") → no se empatan golpes.
- **Fin del golpe / inicio del golpe**: el último tramo de 4 golpes con golpes parejos (cresta del peine ≥2.2×
  el promedio) y bajos ≥30 % de la mediana. Más inicio/fin del sonido (umbral 18 % de la mediana de volumen).
- **Voz**: modelo de Essentia `voice_instrumental-discogs-effnet-1` sobre los embeddings Discogs-EffNet que
  ya se usan (parches de ~2 s cada ~1 s). Basta con los primeros ~60 s y los últimos ~60 s.
- **Tono** (nuevo, no probado): clave musical por cromagrama (perfil Krumhansl o similar) en notación Camelot
  (8A, 9B…) para juntar tonos compatibles (mismo número, ±1, o A↔B del mismo número).

**Dónde corre**:
- **Celular**: todo, incluida la voz (onnxruntime-web en el WebView + los modelos; el usuario acepta el APK
  más pesado). Analiza la **siguiente** canción en cuanto empieza la actual (y la actual si falta), en
  segundo plano sin trabar la interfaz (Worker o trozos pequeños). Cachea en el almacenamiento de la app.
- **Compu**: lo mismo, junto al análisis que ya hace `audio-analysis.js` / `audio-worker.js`, y viaja al
  celular en el APK por `build.mjs` (como `audio-features.json`) para que la mayoría llegue lista.

### 2. Elegir la transición (de mejor a peor)

1. **A · mezcla larga** — ambos ritmos confiables, compatibles (≤7 % de diferencia, considerando ×½/×2) y hay
   hueco: la vieja deja de cantar antes de que cante la nueva. Duración: lo que dé el hueco, en múltiplos de
   4 golpes, entre 8 y 64 golpes, terminando en el fin del golpe de la vieja. La nueva puede entrar desde su
   intro (aunque no traiga batería todavía), contando sus golpes hacia atrás.
2. **C · corte en el golpe** — se conoce el ritmo de la vieja pero no hay hueco o no combinan.
3. **Respaldo** — no hay análisis a tiempo: transición suave de unos segundos antes del fin del sonido, sin
   empatar golpes, la nueva subiendo.

Siempre se termina antes de la parte final sin golpe (si existe); esa parte se corta.

### 3. Cómo suena cada una

- **A**: la nueva sube de −40 dB a 0 en la primera mitad (curva en decibeles), **sin bajos** (lowshelf
  ~220 Hz a −30 dB). A la mitad, en un golpe (y de preferencia en el "uno" del compás), cambio de bajos de
  una sola vez. Después la vieja baja en decibeles y un filtro pasa-altos le va quitando cuerpo
  (20 → 1200 Hz). **Ajuste por lo de la tuba**: tras el cambio de bajos la vieja se va en la mitad de lo
  que queda (no en toda la segunda mitad).
- **C**: 4 golpes (el usuario pidió notar la subida; se puede llevar a 8): la vieja se aleja con pasa-altos
  (20 → 1500 Hz), en el último golpe suelta eco (retardo ½ golpe, realimentación 0.5, pasa-bajos 2.5 kHz); la
  nueva sube debajo sin bajos de −40 a −6 dB y cae completa con bajos justo en el golpe.
- **Respaldo**: curvas en decibeles, ~6 s.
- **Ritmo**: la nueva se toca a `rate = BPM vieja / BPM nueva` con `preservesPitch`, sincronizada con
  "mano en el disco" (cada ~60 ms se corrige la velocidad ±4 % según el desfase) hasta el final de la mezcla,
  y luego regresa a 1.0 poco a poco (5 s).

### 4. Audio (dos "tornamesas")

El elemento `audio` principal sigue siendo siempre **la canción actual** (barra, letra, notificación,
estadísticas, DJ no cambian). Al empezar una mezcla, la vieja pasa a un segundo elemento `<audio>` (relevo
alineado a <10 ms con cruce de 60 ms) y el principal carga la nueva en silencio, se alinea y entra con las
curvas. Cadena: principal → lowshelf → ganancia → analizador → volumen; segundo → lowshelf → pasa-altos →
ganancia (+ envío a eco) → volumen. El volumen de la app y el "agacharse" cuando habla Nat aplican a ambas.

### 5. Casos

- **Tú le das "siguiente"**: cambio rápido y suave de ~1 s, sin esperar.
- **Álbum que se pega** (la vieja termina sin silencio y la siguiente es del mismo álbum y en orden): sin
  mezcla, se pegan tal cual.
- **Pausa, adelantar, cambiar de canción o de lista durante una mezcla**: se cancela limpio (se queda la
  que el usuario eligió, sin curvas pendientes ni la tornamesa sonando).
- **Repetir una canción** / fin de la lista sin reproducción automática: sin mezcla.
- **Nat**: dentro de un bloque se mezcla; al terminar el bloque habla ella como hoy.
- **Ajustes**: interruptor "Mezclar canciones", prendido de entrada.

### 6. DJ Nat: bloques más elaborados

Al armar un bloque (`buildBlock`), además de lo que ya pesa (gustos, no repetir, descubrir), se **ordenan**
sus canciones para maximizar transiciones buenas: puntaje por par = A posible (ritmo compatible + hueco de
voz) > C; con tono compatible y ritmos cercanos sumando. Se buscan buenos órdenes con algo simple (vecino más
cercano desde la primera + intercambios), sin cambiar qué canciones entran. Si a una canción le falta
análisis, va donde menos estorbe.

### 7. Arreglo incluido: sonido entrecortado

`AudioContext` pasa a `latencyHint: 'playback'` (colchón ~21 ms + salida ~0.25 s en el celular, antes ~5 ms).
Ya aplicado en `renderer.js`. Revisar si la letra se adelanta ~0.25 s; si sí, compensar con `outputLatency`.

## Decisiones que quedan al que lo construya

- Estructura del código (módulo nuevo `mixer.js` recomendado) y formato del caché de análisis.
- Detección del "uno" del compás (si no es fiable, basta con golpes).
- Algoritmo exacto de tono y de orden del bloque (lo de arriba es la idea).
- Cómo correr el análisis del celular sin trabar (Worker vs. trozos).

## Llamadas mías (para que el usuario las revise)

- La duración del corte C se queda en 4 golpes; se prueba 8 si la subida se sigue sintiendo rápida.
- Tras el cambio de bajos en A la vieja se va en la mitad del tiempo restante (por lo de la tuba).
- El análisis de voz usa sólo el primer y el último minuto de cada canción (más rápido en el celular).
