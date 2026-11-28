# Música de internet en el celular — diseño

Fecha: 2026-11-28 · Aplica al celular (Spotidown-movil); la compu queda para después (yt-dlp).

## Para qué

No depender sólo de la música descargada: desde el celular, sin la compu, buscar canciones en
internet (YouTube Music), escucharlas al momento con letra sincronizada, y tratarlas como cualquier
otra canción: darles like, meterlas en tu biblioteca, que Nat las use en sus bloques, y descargarlas
(con letra y carátula, como el Downloader) cuando quieras tenerlas sin datos.

## Metas

- Buscar en internet desde la pestaña Buscar del celular, sin la compu.
- Reproducir al momento (streaming), con la barra, la notificación, los audífonos y la pantalla apagada
  funcionando igual que con las descargadas.
- Letra sincronizada para las de internet (lrclib, misma lógica que el Downloader).
- Una canción de internet puede quedarse en tu biblioteca sin descargarla: like, historial,
  estadísticas, fila, Nat, mezclas.
- Botón Descargar: la guarda en tu carpeta de música con letra y carátula; sigue siendo "la misma"
  (no pierde likes ni historial).
- Nat también usa internet por su cuenta mientras haya conexión (wifi o datos): descubrimientos en sus
  bloques y peticiones de canciones que no tienes.

## No metas

- La versión de la compu (después, con yt-dlp).
- Playlists o álbumes completos de internet (por ahora sólo canciones; artistas/álbumes de internet
  quedan para después).
- Convertir a MP3.

## Anti-metas

- Que deje de sonar a media canción porque el enlace de YouTube caducó.
- Que la app se trabe o truene si no hay internet o YouTube cambia algo: las descargadas siempre
  funcionan, y lo de internet avisa y se salta.
- Que una canción de internet que ya descargaste aparezca dos veces.
- Gastar datos de más sin que lo sepas.

## Enfoques considerados

| | Enfoque | Pros | Contras | Decisión |
|---|---|---|---|---|
| A | Plugin nativo con **NewPipeExtractor** (Java) | el más estable; lo arreglan en días cuando YouTube cambia | código Java nuevo; actualizarlo = APK nuevo | ✅ elegido por el usuario |
| B | youtubei.js en el WebView | sin nativo; serviría para la compu | se rompe más seguido; más lento | ❌ |
| C | La compu como servidor | estable | necesita la compu prendida (falló con un VPS) | ❌ |

## Cómo funciona

### 1. Plugin nativo `Internet` (Java, `android/app/.../InternetPlugin.java`)

Con NewPipeExtractor (servicio YouTube; búsqueda con el filtro de "canciones" de YouTube Music):

- `search({ q })` → `[{ id, title, artist, album?, duration, thumb }]` (hasta 20).
- `related({ id })` → igual que `search`: las canciones relacionadas de esa (para los descubrimientos de Nat).
- `stream({ id })` → `{ url, mime, bitrate, expires }`: el mejor audio sólo-audio (opus/m4a ~128–160
  kbps). El enlace caduca (horas): se pide al empezar a sonar y se vuelve a pedir si falla.
- `download({ id, title, artist, album, thumbUrl, lrc? })` → `{ path }`: baja el audio a la carpeta de
  música (`Music/Spotidown/<Artista> - <Título>.m4a`), le pone título/artista/álbum/carátula y avisa
  a MediaStore para que aparezca en la biblioteca. Avance por evento `downloadProgress`.
- Todo en hilos de fondo (nunca en el hilo de la interfaz). Errores como `{ error }` (igual que el
  resto de `api`).
- Requiere `coreLibraryDesugaring` (minSdk 22) y el permiso de internet (ya está por Capacitor).

### 2. Canciones de internet en la app (`renderer.js` + `api-mobile.js`)

- **Identidad**: `path = 'yt:<id>'`. Con eso likes, historial, estadísticas, fila, menús y Nat
  funcionan sin cambios (todos usan `song.path`).
- **Catálogo**: `internet-songs.json` (Filesystem del celular) con las canciones de internet que
  están en tu biblioteca: `{ [path]: { title, artist, album, duration, cover, addedAt } }`. Entran al
  catálogo al darles like, al agregarlas a la biblioteca (menú "Agregar a tu biblioteca") o a la fila.
  Las del catálogo se suman a `allSongs` al cargar la biblioteca, con `online: true`.
- **Buscar**: en la pestaña Buscar, abajo de lo tuyo, una sección **"En internet"** con los resultados
  (se piden 400 ms después de dejar de escribir, sólo con 2+ letras). Si una ya la tienes descargada
  (mismo título+artista por `songKey`) no se repite: se marca como "Descargada".
- **Reproducir**: `loadAndPlay` con `song.online` pide `api.stream(id)` y pone ese enlace; mientras,
  la barra muestra que está cargando. Si el enlace falla a media canción (caducó o se cortó la red), se
  pide otro y se sigue desde donde iba (una vez); si vuelve a fallar, se salta a la siguiente con aviso.
- **Sin internet**: las de internet se ven atenuadas y se saltan solas en la fila, con un aviso.
- **Letra**: para las de internet, lrclib (`/api/search` por artista+título, elegir la de duración más
  cercana, con reintentos como el Downloader); se guarda en caché por canción.
- **Géneros / mood**: Last.fm (ya en `lastfm-web.js`) les da géneros como a las demás; el análisis de
  audio de la compu no existe para ellas.
- **Nat con internet** (sólo si hay conexión, wifi o datos):
  - **Descubrimientos**: en cada bloque mete 1–2 canciones que no tienes, parecidas a la vibra: las
    "relacionadas" de una o dos canciones del bloque, quitando las que ya tienes (por `songKey`) o ya
    sonaron en la sesión. No abren el bloque. Las presenta como hallazgo ("esta no la tienes, te la
    encontré") — se le pasa a Gemini como dato del bloque (`descubrimiento: true`).
  - **Peticiones**: si pides una canción o artista que no está en tu biblioteca, lo busca en internet y
    lo pone (canción: la mejor coincidencia; artista: sus canciones principales).
  - Esas canciones no entran solas al catálogo: quedan en el historial; con like o descarga se quedan.
  - Las de internet de tu biblioteca entran a sus bloques como cualquier otra.
  - Sin conexión, Nat funciona como hoy, sólo con lo tuyo.
- **Mezclas**: medirlas exigiría bajar el audio aparte (más datos), así que una de internet sin
  descargar usa el corte en el golpe o la transición suave; al descargarla, se mide como cualquier otra.
- **Descargar**: botón en la fila de resultados, en Reproduciendo y en el menú de canción. Al terminar,
  la canción pasa de `yt:<id>` a su archivo: se migran likes, historial (`listens`/`playLog`), fila y
  catálogo a la nueva ruta, y se quita del catálogo de internet. La letra se guarda como `.lrc` junto al
  archivo (la app lee `.lrc` si el archivo no trae letra incrustada).

### 3. Datos

- Streaming ~128–160 kbps (≈1 MB por minuto). En Ajustes: "Calidad en datos móviles: normal / ahorro
  (~64 kbps)". Por defecto normal.

## Decisiones que quedan al que lo construya

- Versión exacta de NewPipeExtractor (la última de JitPack que compile) y su configuración de
  `Downloader` (cliente HTTP con OkHttp o HttpURLConnection).
- Cómo etiquetar el `.m4a` (mp4parser, JAudioTagger o MediaMetadata) — lo que pese menos.
- Diseño visual exacto de la sección "En internet" (siguiendo el de Buscar).

## Llamadas mías (para que el usuario las revise)

- Las de internet sin descargar no tienen mezcla larga (sólo corte o suave), para no gastar datos extra.
- Descarga en `.m4a` (sin convertir a MP3) y la letra como `.lrc` al lado.
- Por ahora sólo canciones; artistas y álbumes de internet después.
- Nat mete 1–2 descubrimientos por bloque (no más, para que siga siendo tu música).
- Calidad normal por defecto, con opción de ahorro.
