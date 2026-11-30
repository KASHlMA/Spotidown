// Canciones de internet (YouTube Music): su identidad dentro de la app ('yt:<id>'), el catálogo de las
// que están en tu biblioteca sin descargar, quitar de los resultados las que ya tienes, pasar likes e
// historial a la ruta del archivo al descargarla, y elegir la letra de lrclib.
// Sin dependencias: global Online en el navegador, module en Node (pruebas).
;(function (root) {
  const PREFIX = 'yt:'

  // Las carátulas de YouTube Music vienen de yt3.googleusercontent.com / yt3.ggpht.com, que en algunas
  // redes no cargan; la misma imagen está en lh3.googleusercontent.com
  const fixThumb = u => (typeof u === 'string' ? u.replace(/^https?:\/\/(yt3\.googleusercontent\.com|yt3\.ggpht\.com)\//, 'https://lh3.googleusercontent.com/') : u)

  // Las "relacionadas" de YouTube traen videos: "Queen – Bohemian Rhapsody (Official Video Remastered)"
  // de "Queen Official". Se dejan como canción: "Bohemian Rhapsody" de "Queen"
  const VIDEO_TAG = /\s*[([][^)\]]*\b(official|video|audio|lyrics?|letra|visuali[sz]er|videoclip|clip oficial|en vivo oficial)\b[^)\]]*[)\]]/gi
  function cleanArtist(a) {
    return String(a || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s+(Official|Oficial)$/i, '').trim()
  }
  function cleanVideoTitle(t, artist) {
    let x = String(t || '').replace(VIDEO_TAG, '').replace(/\s*\|\s*.*$/, '').trim()
    const m = x.match(/^(.+?)\s+[-–—]\s+(.+)$/)
    if (m && artist && fold(m[1]).includes(fold(artist).split(' ')[0])) x = m[2].trim()
    return x || String(t || '')
  }

  function toSong(it) {
    const artist = cleanArtist(it.artist)
    return { path: PREFIX + it.id, id: it.id, title: cleanVideoTitle(it.title, artist), artist, album: it.album || '',
      duration: it.duration || 0, cover: fixThumb(it.thumb || it.cover) || null, online: true }
  }
  const isOnline = s => !!s && typeof s.path === 'string' && s.path.startsWith(PREFIX)

  // Las de internet que ya tienes descargadas no se repiten
  function dedupe(results, local, keyOf) {
    const have = new Set(local.filter(s => !isOnline(s)).map(keyOf))
    const seen = new Set()
    return results.filter(s => { const k = keyOf(s); if (have.has(k) || seen.has(k)) return false; seen.add(k); return true })
  }

  function addToCatalog(cat, song, now = Date.now()) {
    const songs = { ...(cat?.songs || {}) }
    if (!songs[song.path]) {
      const { title, artist, album, duration, cover } = song
      songs[song.path] = { title, artist, album, duration, cover, addedAt: now }
    }
    return { version: 1, songs }
  }
  function removeFromCatalog(cat, path) {
    const songs = { ...(cat?.songs || {}) }
    delete songs[path]
    return { version: 1, songs }
  }

  // Al descargarla: lo que apuntaba a 'yt:<id>' ahora apunta al archivo (sin duplicar likes)
  function migratePath(state, from, to) {
    const swap = p => (p === from ? to : p)
    const liked = []
    for (const p of state.liked || []) { const q = swap(p); if (!liked.includes(q)) liked.push(q) }
    return {
      liked,
      listens: (state.listens || []).map(([p, ...rest]) => [swap(p), ...rest]),
      playLog: (state.playLog || []).map(([p, ...rest]) => [swap(p), ...rest]),
      queue: (state.queue || []).map(swap),
    }
  }

  // Fuera las líneas que no son letra: créditos (作曲 / 作词 / 编曲 / Composer / Lyricist / Producer /
  // Written by…) y marcas de sección como [Intro], [Coro]
  const CREDIT = /^\s*(作曲|作词|作詞|编曲|編曲|制作人|製作人|混音|母带|composer|composed by|lyricist|lyrics by|written by|producer|produced by|arranger|letra|música|musica)\s*[:：]/i
  const SECTION = /^\s*\[[^\]]*\]\s*$/
  function cleanLyrics(text) {
    if (!text) return text
    const keep = text.split('\n').filter(line => {
      const body = line.replace(/^\s*\[\d+:\d+(?:[.:]\d+)?\]\s*/, '')
      return !CREDIT.test(body) && !SECTION.test(body)
    })
    return keep.join('\n').trim() || null
  }

  // De los resultados de lrclib: la sincronizada de duración más cercana (±10 s); si no hay, la simple
  function pickLyrics(results, duration) {
    const near = (results || []).filter(r => Math.abs((r.duration || 0) - duration) <= 10)
      .sort((a, b) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration))
    const synced = near.find(r => r.syncedLyrics)
    if (synced) return cleanLyrics(synced.syncedLyrics)
    const plain = near.find(r => r.plainLyrics)
    return plain ? cleanLyrics(plain.plainLyrics) : null
  }

  // ── Ordenar lo que regresa YouTube Music (traía canciones de otros artistas y covers revueltos) ──
  function fold(s) { return foldS(s) }
  const foldS = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ').trim()
  const words = s => fold(s).split(' ').filter(w => w.length >= 2)
  // versiones que no son la canción: con letra, karaoke, aceleradas/lentas, 8D
  const JUNK = /\b(lyrics?|letra|karaoke|8d|slowed|sped up|nightcore|reverb)\b/
  function rankResults(results, q) {
    const tokens = [...new Set(words(q))]
    if (!tokens.length) return results
    const need = Math.ceil(tokens.length / 2)
    return results.map((s, i) => {
      if (JUNK.test(fold(s.title))) return null
      const tw = new Set(words(s.title)), aw = words(s.artist)
      const all = new Set([...tw, ...aw])
      const matched = tokens.filter(t => all.has(t)).length
      if (matched < need) return null   // nada (o casi nada) de lo que escribiste
      let score = matched / tokens.length
      if (aw.length && aw.every(w => tokens.includes(w))) score += 1   // nombraste al artista
      if (tw.size && [...tw].every(w => tokens.includes(w))) score += 0.5   // nombraste la canción
      return { s, i, score }
    }).filter(Boolean).sort((a, b) => b.score - a.score || a.i - b.i).map(x => x.s)
  }

  const api = { PREFIX, fixThumb, cleanArtist, cleanVideoTitle, isJunk: t => JUNK.test(fold(t)), toSong, isOnline, dedupe, addToCatalog, removeFromCatalog, migratePath, pickLyrics, cleanLyrics, rankResults }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.Online = api
})(typeof self !== 'undefined' ? self : this)
