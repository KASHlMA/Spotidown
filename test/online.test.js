const test = require('node:test')
const assert = require('node:assert')
const Online = require('../online')

const item = { id: 'abc', title: 'MIENTRAS DUERMES', artist: 'Junior H', duration: 227, thumb: 'https://i/x.jpg' }
const keyOf = s => (s.title + '|' + s.artist).toLowerCase()

test('toSong arma la identidad yt: y marca online', () => {
  const s = Online.toSong(item)
  assert.equal(s.path, 'yt:abc'); assert.equal(s.id, 'abc'); assert.equal(s.online, true)
  assert.equal(s.cover, 'https://i/x.jpg'); assert.equal(s.duration, 227)
  assert.ok(Online.isOnline(s) && !Online.isOnline({ path: '/m/a.mp3' }))
})

test('dedupe quita de internet las que ya tienes descargadas', () => {
  const local = [{ path: '/m/md.mp3', title: 'Mientras Duermes', artist: 'Junior H' }]
  const net = [Online.toSong(item), Online.toSong({ ...item, id: 'zzz', title: 'Otra' })]
  const out = Online.dedupe(net, local, keyOf)
  assert.deepEqual(out.map(s => s.id), ['zzz'])
})

test('addToCatalog no duplica y removeFromCatalog la quita', () => {
  let cat = { version: 1, songs: {} }
  cat = Online.addToCatalog(cat, Online.toSong(item), 1000)
  cat = Online.addToCatalog(cat, Online.toSong(item), 2000)
  assert.equal(Object.keys(cat.songs).length, 1)
  assert.equal(cat.songs['yt:abc'].addedAt, 1000)
  cat = Online.removeFromCatalog(cat, 'yt:abc')
  assert.equal(Object.keys(cat.songs).length, 0)
})

test('migratePath pasa likes, escuchas, historial y fila a la ruta descargada', () => {
  const state = {
    liked: ['yt:abc', '/m/b.mp3'],
    listens: [['yt:abc', 1, 40], ['/m/b.mp3', 2, 50]],
    playLog: [['yt:abc', 1]],
    queue: ['/m/b.mp3', 'yt:abc'],
  }
  const out = Online.migratePath(state, 'yt:abc', '/m/a.m4a')
  assert.deepEqual(out.liked, ['/m/a.m4a', '/m/b.mp3'])
  assert.deepEqual(out.listens, [['/m/a.m4a', 1, 40], ['/m/b.mp3', 2, 50]])
  assert.deepEqual(out.playLog, [['/m/a.m4a', 1]])
  assert.deepEqual(out.queue, ['/m/b.mp3', '/m/a.m4a'])
})

test('migratePath no duplica un like que ya existía con la ruta nueva', () => {
  const out = Online.migratePath({ liked: ['yt:abc', '/m/a.m4a'], listens: [], playLog: [], queue: [] }, 'yt:abc', '/m/a.m4a')
  assert.deepEqual(out.liked, ['/m/a.m4a'])
})

test('pickLyrics prefiere la sincronizada de duración más cercana', () => {
  const res = [
    { duration: 240, syncedLyrics: '[00:01.00] lejos', plainLyrics: 'lejos' },
    { duration: 181, syncedLyrics: '[00:01.00] cerca', plainLyrics: 'cerca' },
    { duration: 180, syncedLyrics: null, plainLyrics: 'simple' },
  ]
  assert.equal(Online.pickLyrics(res, 180), '[00:01.00] cerca')
  assert.equal(Online.pickLyrics([{ duration: 180, syncedLyrics: null, plainLyrics: 'simple' }], 180), 'simple')
  assert.equal(Online.pickLyrics([], 180), null)
})

test('la letra de internet sin créditos de compositores ni marcas como [Intro]', () => {
  const lrc = '[00:00.10] 作曲 : Benito A. Martínez Ocasio/Roberto Rosado\n[00:00.50] 作词 : Benito\n[00:01.00] [Intro]\n[00:12.30] Ey, ¿qué pasó?\n[00:15.00] Composer: Tainy\n[00:16.00] Me fui pa la calle'
  const out = Online.pickLyrics([{ duration: 180, syncedLyrics: lrc }], 180)
  assert.equal(out, '[00:12.30] Ey, ¿qué pasó?\n[00:16.00] Me fui pa la calle')
})
