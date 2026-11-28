# Música de internet en el celular — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Buscar, escuchar, guardar en tu biblioteca y descargar canciones de YouTube Music desde el celular sin la compu, y que Nat las use (descubrimientos y peticiones) cuando hay conexión.

**Architecture:** Un plugin nativo de Capacitor (`InternetPlugin.java`, NewPipeExtractor v0.27.1) hace búsqueda, relacionadas, enlace de audio y descarga. La interfaz trata cada canción de internet como una canción con `path = 'yt:<id>'` y `online: true`; un módulo puro (`online.js`) concentra la lógica probada con `node --test` (identidad, catálogo, deduplicado, migración de ruta al descargar, elección de letra de lrclib). `renderer.js` y `api-mobile.js` lo conectan.

**Tech Stack:** Java 17 + Capacitor 6 + NewPipeExtractor (JitPack) + OkHttp; JavaScript clásico en la interfaz; `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-28-musica-de-internet-design.md`

## Global Constraints

- Rama `internet` en escritorio y en `mobile/` (sale de `mezclas`).
- Commits en español, sin `Co-Authored-By` ni "Generated with Claude Code"; comentarios en español.
- Identidad de una canción de internet: `path = 'yt:' + videoId`, `online: true`.
- Catálogo en el celular: `internet-songs.json` (`readJson`/`writeJson` de `api-mobile.js`), forma `{ version: 1, songs: { [path]: { title, artist, album, duration, cover, addedAt } } }`.
- Descargas en `Music/Spotidown/<Artista> - <Título>.m4a` + `.lrc` al lado; sin convertir a MP3.
- Las de internet sin descargar no tienen mezcla larga: `mixInfo` devuelve `null` para `online` (corte o suave).
- Nat: 1–2 descubrimientos por bloque, nunca el primero; sólo con conexión.
- Calidad: normal (mejor audio ≤ 160 kbps) o ahorro (≤ 70 kbps), `load('netQuality', 'normal')`.
- En escritorio no cambia nada visible (`api.netSearch` no existe allí → la sección "En internet" no aparece).

## Review Focus

1. **Sin internet o YouTube caído a media canción** → se pide un enlace nuevo una vez y sigue; si falla, salta a la siguiente con aviso, nunca se queda callado (Task 5).
2. **Descargar una canción que ya está en la fila, en likes y en el historial** → no se duplica y no pierde nada (Task 2 pruebas de migración, Task 7).
3. **Búsqueda mientras escribes rápido** → sólo cuenta la última búsqueda (resultados viejos no pisan los nuevos) (Task 4).
4. **La misma canción descargada y de internet** → aparece una vez, la descargada (Task 2 `dedupe`, Task 4).
5. **Nat con datos lentos** → si no consigue las relacionadas a tiempo (5 s), arma el bloque sólo con lo tuyo (Task 8).

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `mobile/android/app/build.gradle` | Dependencia NewPipeExtractor + OkHttp, desugaring |
| `mobile/android/app/src/main/java/com/kashima/spotidown/InternetPlugin.java` (nuevo) | `search`, `related`, `stream`, `download` (+ evento `downloadProgress`) |
| `mobile/android/app/src/main/java/com/kashima/spotidown/NetDownloader.java` (nuevo) | `Downloader` de NewPipe con OkHttp |
| `mobile/android/.../MainActivity.java` | `registerPlugin(InternetPlugin.class)` |
| `online.js` (nuevo, escritorio, UMD global `Online`) | identidad, catálogo, deduplicado, migración, elección de letra lrclib |
| `mobile/src/api-mobile.js` | `api.netSearch/netRelated/netStream/netDownload/onNetProgress`, catálogo, letra lrclib, `fileUrl` sin cambios |
| `renderer.js` | sección "En internet", reproducción online, catálogo en `allSongs`, descargar, Nat |
| `index.html` / `styles.css` / `mobile/src/mobile.css` | sección "En internet", estados (cargando, sin conexión, descargada) |
| `test/online.test.js` (nuevo) | pruebas de `online.js` |

---

### Task 1: Plugin nativo que busca y da el audio (lo más riesgoso primero)

**Files:** `mobile/android/app/build.gradle`, `mobile/android/build.gradle` (repo JitPack), `InternetPlugin.java`, `NetDownloader.java`, `MainActivity.java`

**Interfaces:**
- Produces (JS, vía `registerPlugin('Internet')`): `search({ q }) → { items: [{ id, title, artist, album, duration, thumb }] }`; `related({ id }) → { items: [...] }`; `stream({ id, quality: 'normal'|'ahorro' }) → { url, mime, bitrate }`.

- [ ] **Step 1:** Agregar `maven { url 'https://jitpack.io' }`, `implementation 'com.github.TeamNewPipe.NewPipeExtractor:extractor:v0.27.1'` (si JitPack no la resuelve con ese grupo, `com.github.TeamNewPipe:NewPipeExtractor:v0.27.1`), `implementation 'com.squareup.okhttp3:okhttp:4.12.0'`, `coreLibraryDesugaringEnabled true` + `coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs_nio:2.1.5'`, Java 17.
- [ ] **Step 2:** `NetDownloader extends org.schabi.newpipe.extractor.downloader.Downloader` con OkHttp (método `execute(Request)`, User-Agent de navegador de escritorio, timeouts 15 s). `NewPipe.init(new NetDownloader(), new Localization("es", "MX"), new ContentCountry("MX"))` una vez en `load()`.
- [ ] **Step 3:** `search`: `ServiceList.YouTube.getSearchExtractor(q, List.of(YoutubeSearchQueryHandlerFactory.MUSIC_SONGS), "")`, `fetchPage()`, primeras 20 `StreamInfoItem` → id (de la URL), título, artista (`getUploaderName`, sin " - Topic"), duración, miniatura más grande. `related`: `StreamInfo.getInfo(...)` → `getRelatedItems()` filtrando `StreamInfoItem`. `stream`: `StreamInfo.getInfo(...)` → `getAudioStreams()`, el de mayor `averageBitrate` ≤ 160 (normal) o ≤ 70 (ahorro) kbps (si no hay, el más bajo). Todo en un `ExecutorService` de 2 hilos; errores → `call.reject(mensaje)`.
- [ ] **Step 4: Verificación en el celular** (APK + devtools): `await Capacitor.Plugins.Internet.search({ q: 'junior h mientras duermes' })` → al menos 5 resultados con título "MIENTRAS DUERMES" y artista "Junior H" entre los 3 primeros; `stream` de ese id → `url` que, puesta en un `<audio>` temporal, suena (evento `playing` < 5 s); `related` → ≥ 5 items. Expected: todo en < 6 s con wifi.
- [ ] **Step 5: Commit** (mobile) — `"feat: plugin para buscar y escuchar canciones de internet (NewPipeExtractor)"`

### Task 2: Lógica pura de canciones de internet (`online.js`)

**Files:** Create `online.js`, `test/online.test.js`; Modify `mobile/build.mjs` (copiar `online.js`), `index.html` (`<script src="online.js">` antes de `renderer.js`)

**Interfaces:**
- Produces: `Online.toSong(item) → Song` (`{ path: 'yt:'+id, id, title, artist, album, duration, cover: thumb, online: true }`); `Online.isOnline(song) → boolean`; `Online.dedupe(results: Song[], local: Song[], keyOf: (s) => string) → Song[]` (quita las que ya tienes; marca `downloaded: true` si coinciden); `Online.addToCatalog(cat, song, now) → cat` / `removeFromCatalog(cat, path) → cat`; `Online.migratePath(state, from, to) → state` donde `state = { liked: string[], listens: [path, ts, secs][], playLog: [path, ts][], queue: string[] }`; `Online.pickLyrics(results: { duration, syncedLyrics, plainLyrics }[], duration) → string|null` (la sincronizada de duración más cercana ±10 s; si no, la simple más cercana; si no, null).

- [ ] **Step 1: Pruebas que fallan:** `toSong` arma `yt:abc` y `online`; `dedupe` con una descargada igual (mismo `keyOf`) la quita del resultado de internet; `addToCatalog` dos veces no duplica; `migratePath` cambia likes, listens, playLog y fila de `yt:abc` a `/m/a.m4a` sin tocar las demás y sin duplicar un like que ya existía con la ruta nueva; `pickLyrics` prefiere la sincronizada de duración 181 sobre una de 240 para una canción de 180, y devuelve null con lista vacía.
- [ ] **Step 2:** `npm test` · FAIL (no existe `online.js`).
- [ ] **Step 3:** Implementar (UMD como `mix-plan.js`).
- [ ] **Step 4:** `npm test` · PASS.
- [ ] **Step 5: Commit** — `"feat: lógica de las canciones de internet (identidad, catálogo, migración al descargar, letra)"`

### Task 3: Puente en el celular (`api-mobile.js`)

**Files:** `mobile/src/api-mobile.js`

**Interfaces:**
- Consumes: plugin `Internet` (Task 1), `Online` (Task 2).
- Produces (`window.api`, sólo celular): `netSearch(q) → Promise<Song[]>`, `netRelated(id) → Promise<Song[]>`, `netStream(id) → Promise<{ url }>` (calidad de `localStorage sd.netQuality`), `netOnline() → boolean` (`navigator.onLine`), `netCatalog() → Promise<cat>`, `netCatalogSave(cat) → void`, `netLyrics(song) → Promise<string|null>` (lrclib `/api/search?track_name&artist_name` con `CapacitorHttp`, 3 reintentos con 1 s/2 s/4 s en 429/503, `Online.pickLyrics`, caché en `net-lyrics.json`).

- [ ] **Step 1:** Implementar; errores como `{ error }`, igual que el resto de `api`.
- [ ] **Step 2: Verificación en el celular:** `await api.netSearch('junior h mientras duermes')` → `Song[]` con `path` `yt:`; `await api.netLyrics(songs[0])` → texto que empieza con `[mm:ss`.
- [ ] **Step 3: Commit** (mobile) — `"feat: búsqueda, audio, catálogo y letra de internet en el puente del celular"`

### Task 4: "En internet" en Buscar

**Files:** `index.html` (sección `#search-net` bajo canciones), `renderer.js` (`buildSearch`), `styles.css`, `mobile/src/mobile.css`

**Interfaces:**
- Consumes: `api.netSearch`, `Online.dedupe`.

- [ ] **Step 1:** Al construir la búsqueda con 2+ letras, 400 ms después de dejar de escribir, `api.netSearch(q)`; contador de búsqueda (`netSeq`): si llega una respuesta vieja, se ignora. Resultados con `Online.dedupe(res, allSongs, songKey)`, hasta 10 filas (`searchRow`), con la etiqueta "Descargada" si aplica y botón descargar (Task 7). Sin conexión: la sección muestra "Sin conexión". Sólo si `api.netSearch` existe.
- [ ] **Step 2: Verificación en el celular:** escribir "mientras duermes" rápido letra por letra → la sección muestra los resultados de "mientras duermes" (no de "mientr"); la que ya tienes descargada no sale duplicada; modo avión → "Sin conexión" y lo tuyo sigue igual.
- [ ] **Step 3: Commit** (escritorio) — `"feat: resultados de internet en Buscar"`

### Task 5: Reproducir canciones de internet

**Files:** `renderer.js` (`loadAndPlay`, `toFileUrl`, error de reproducción, letra, `mixInfo`)

- [ ] **Step 1:** En `loadAndPlay`, si `song.online`: mostrar "Cargando…" en la barra, `api.netStream(song.id)` → `audio.src = url`; un contador de carga ignora respuestas viejas (cambiaste de canción mientras cargaba). Si `netStream` falla o sin conexión → aviso "No se pudo cargar de internet" y `nextSong()`.
- [ ] **Step 2:** En `error` del `<audio>` con canción online: una vez, pedir enlace nuevo y `currentTime = lo que iba`; segunda vez → aviso y `nextSong()`.
- [ ] **Step 3:** Letra: si `song.online`, `api.netLyrics(song)` en lugar de leer el archivo. Mezclas: `mixInfo` devuelve `null` si `song.online`. Carátula: `song.cover` (URL) ya funciona en la notificación (`api-mobile.js` la convierte a `data:`).
- [ ] **Step 4: Verificación en el celular:** tocar un resultado de internet → suena en < 5 s con carátula, letra y notificación; pantalla apagada 2 min → sigue; adelantar a media canción → funciona; modo avión a media canción y quitarlo a los 10 s → retoma o salta con aviso, nunca se queda callada.
- [ ] **Step 5: Commit** — `"feat: reproducir canciones de internet con letra, y que no se quede callada si falla la red"`

### Task 6: Biblioteca: like, agregar y catálogo

**Files:** `renderer.js` (carga de biblioteca, `toggleLike`, menú de canción), `mobile/src/api-mobile.js` (si hace falta guardar)

- [ ] **Step 1:** Al cargar la biblioteca, sumar a `allSongs` las del catálogo (`api.netCatalog`) como `Online.toSong`. Like a una online → `Online.addToCatalog` + guardar; menú de canción: "Agregar a tu biblioteca" / "Quitar de tu biblioteca" para online. Sin conexión, las online en listas se ven atenuadas (`.offline`) y `nextSong` las salta.
- [ ] **Step 2:** Géneros: las online pasan por el mismo etiquetado de Last.fm que las demás (`lookupOf`/`applyTags` por título y artista); comprobar que no dependan de la ruta de archivo.
- [ ] **Step 3: Verificación:** dar like a una de internet → aparece en Tus me gusta (con su género de Last.fm) y sigue tras reiniciar la app; en modo avión se ve atenuada y la fila la salta.
- [ ] **Step 4: Commit** — `"feat: las canciones de internet se pueden quedar en tu biblioteca"`

### Task 7: Descargar

**Files:** `InternetPlugin.java` (`download`), `mobile/src/api-mobile.js` (`netDownload`, `onNetProgress`, escaneo), `renderer.js` (botones, migración), `MusicPlugin.java` (leer `.lrc` al lado si no hay letra incrustada)

**Interfaces:**
- Produces: plugin `download({ id, title, artist, album, thumbUrl, lrc, quality }) → { path }` y evento `downloadProgress { id, pct }`; `api.netDownload(song) → Promise<{ path }>`.

- [ ] **Step 1:** Java: bajar el audio elegido (como `stream`, calidad normal) a `Music/Spotidown/` con MediaStore (Android 10+) o archivo (≤ 9), etiquetas título/artista/álbum/carátula en el `.m4a` (librería que el implementador elija, la más ligera), `.lrc` al lado si viene `lrc`, `MediaScannerConnection.scanFile`. `MusicPlugin.readMeta`: si el archivo no trae letra, leer `<mismo nombre>.lrc`.
- [ ] **Step 2:** JS: botón descargar (fila de resultados, Reproduciendo, menú) con avance; al terminar, re-escanear, `Online.migratePath` sobre likes/`listens`/`playLog`/fila, quitar del catálogo, y si estaba sonando seguir con el archivo sin cortar (cambiar `currentSong` a la local manteniendo el `<audio>` actual hasta que acabe).
- [ ] **Step 3: Verificación:** descargar una que ya tenía like y estaba en el historial → aparece una sola vez en la biblioteca, con like, historial, carátula y letra; funciona en modo avión.
- [ ] **Step 4: Commits** (mobile y escritorio) — `"feat: descargar canciones de internet con letra y carátula, sin perder likes ni historial"`

### Task 8: Nat con internet

**Files:** `renderer.js` (`buildBlock`/bloques, peticiones `djAsk`, datos para `djLine`)

- [ ] **Step 1:** Al armar un bloque con conexión: tomar 1–2 semillas del bloque (no la primera), `api.netRelated(id)` de una descarga o de su búsqueda "<artista> <título>" (máx. 5 s en total, si no → bloque sin descubrimientos), `Online.dedupe` contra la biblioteca y las de la sesión, insertar 1–2 en posiciones 2–4. Marcar `discovery: true`; en los datos que van a Gemini, `descubrimiento: true` para esas.
- [ ] **Step 2:** Peticiones: si la canción o artista pedido no está en la biblioteca y hay conexión, `api.netSearch` y poner la mejor coincidencia (canción) o las 5 primeras del artista.
- [ ] **Step 3: Verificación en el celular:** con wifi, arrancar Nat → el bloque trae 1–2 que no tienes (marcadas) y suenan; pedir "pon Tusa de Karol G" (no descargada) → suena de internet; modo avión → bloques sólo con lo tuyo, sin errores.
- [ ] **Step 4: Commit** — `"feat: Nat descubre canciones de internet en sus bloques y busca lo que le pidas"`

### Task 9: Calidad en Ajustes y cierre

**Files:** `index.html` (Ajustes → Reproducción: "Calidad de internet: Normal / Ahorro de datos"), `renderer.js`

- [ ] **Step 1:** Selector que guarda `netQuality`; sólo visible si `api.netStream` existe.
- [ ] **Step 2: Verificación:** en ahorro, `api.netStream` devuelve bitrate ≤ 70 kbps.
- [ ] **Step 3: Commit** — `"feat: calidad de la música de internet (normal o ahorro de datos)"`
