const test = require('node:test')
const assert = require('node:assert')
const { camelotCompatible } = require('../mix-plan')

test('tonos compatibles (Camelot)', () => {
  for (const [a, b] of [['8A', '8A'], ['8A', '9A'], ['8A', '7A'], ['8A', '8B'], ['12B', '1B'], ['1A', '12A']]) assert.ok(camelotCompatible(a, b), a + ' ' + b)
  for (const [a, b] of [['8A', '10A'], ['8A', '9B'], ['3B', '8B']]) assert.ok(!camelotCompatible(a, b), a + ' ' + b)
})

const { choosePlan } = require('../mix-plan')

// SongInfo armado a mano: rejilla de golpes desde 0; canta hasta lastVoice y desde firstVoice
function info({ bpm = 120, dur = 180, musicEnd, soundEnd, musicStart = 0, soundStart = 0, reliable = true, camelot, lastVoice = 0, firstVoice = 1e9 } = {}) {
  const P = 60 / bpm
  musicEnd = musicEnd ?? dur - 2
  soundEnd = soundEnd ?? dur
  return {
    rhythm: { bpm, dur, soundStart, soundEnd, musicStart, musicEnd, reliable,
      startBeat: Math.ceil(musicStart / P) * P, startPeriod: P, startBpm: bpm,
      endBeat: Math.floor((musicEnd - 30) / P) * P, endPeriod: P, endBpm: bpm },
    key: camelot ? { camelot } : undefined,
    voice: { lastVoiceBefore: t => Math.min(t, lastVoice), firstVoiceAfter: t => Math.max(t, firstVoice) },
  }
}

test('hueco sin voces y ritmo compatible → A, múltiplo de 4 golpes, termina en el fin del golpe', () => {
  const p = choosePlan(info({ bpm: 125, musicEnd: 160, lastVoice: 142 }), info({ bpm: 125, musicStart: 0.5, firstVoice: 20 }), {})
  assert.equal(p.mode, 'A')
  const beats = p.mixLen / p.PA
  assert.ok(Math.abs(beats - Math.round(beats)) < 1e-6 && Math.round(beats) % 4 === 0 && beats >= 8 && beats <= 64, String(beats))
  assert.ok(Math.abs(p.mixStart + p.mixLen - 160) < p.PA)
  assert.ok(p.mixStart >= 142 - (20 - p.bkB) / p.rate, 'la vieja ya no canta cuando canta la nueva')
})
test('las dos cantan hasta el final → C de 4 golpes', () => {
  const p = choosePlan(info({ bpm: 113, musicEnd: 199, lastVoice: 198 }), info({ bpm: 115, firstVoice: 1 }), {})
  assert.equal(p.mode, 'C')
  assert.ok(Math.abs(p.mixLen - 4 * p.PA) < 1e-6)
})
test('ritmos 97 vs 130 → C', () => assert.equal(choosePlan(info({ bpm: 97 }), info({ bpm: 130 }), {}).mode, 'C'))
test('mitad de tempo (62.5 vs 125) cuenta como compatible', () => {
  assert.equal(choosePlan(info({ bpm: 62.5, lastVoice: 100 }), info({ bpm: 125, firstVoice: 30 }), {}).mode, 'A')
})
test('ritmo no confiable de la vieja → C', () => assert.equal(choosePlan(info({ bpm: 120, reliable: false }), info({ bpm: 120 }), {}).mode, 'C'))
test('sin análisis → fade', () => assert.equal(choosePlan(null, null, {}).mode, 'fade'))
test('álbum que se pega → none', () => assert.equal(choosePlan(info({ bpm: 120 }), info({ bpm: 120 }), { gapless: true }).mode, 'none'))
test('canción de 30 s: nunca más larga que lo que hay', () => {
  const p = choosePlan(info({ bpm: 120, dur: 30, musicEnd: 29 }), info({ bpm: 120 }), {})
  assert.ok(p.mixStart >= 0 && p.mixLen <= 12, `${p.mode} ${p.mixStart} ${p.mixLen}`)
})
test('la vieja se corta en el fin del golpe aunque siga sonando (habla al final)', () => {
  assert.equal(choosePlan(info({ bpm: 97, musicEnd: 200, soundEnd: 225 }), info({ bpm: 98 }), {}).cutAt, 200)
})
test('tono no compatible no impide A pero se anota', () => {
  const p = choosePlan(info({ bpm: 125, camelot: '8A', lastVoice: 140 }), info({ bpm: 125, camelot: '2B', firstVoice: 20 }), {})
  assert.equal(p.mode, 'A'); assert.match(p.why, /tono/)
})
