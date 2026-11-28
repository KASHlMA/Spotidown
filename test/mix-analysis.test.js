const test = require('node:test')
const assert = require('node:assert')
const { analyzeRhythm, SR } = require('../mix-analysis')
const { clickTrack, noise, concat } = require('./synth')

test('mide 120 BPM al inicio y al final, confiable', () => {
  const r = analyzeRhythm(clickTrack({ bpm: 120, seconds: 90, sr: SR }), SR)
  assert.ok(Math.abs(r.startBpm - 120) < 0.3 && Math.abs(r.endBpm - 120) < 0.3, `${r.startBpm} ${r.endBpm}`)
  assert.equal(r.reliable, true)
})

test('el fin del golpe ignora 20 s finales sólo de "voz"', () => {
  const pcm = concat(clickTrack({ bpm: 100, seconds: 80, sr: SR }), noise({ seconds: 20, sr: SR, level: 0.3 }))
  const r = analyzeRhythm(pcm, SR)
  assert.ok(Math.abs(r.musicEnd - 80) < 2.5 && r.soundEnd > 98, `${r.musicEnd} ${r.soundEnd}`)
})

test('silencio al inicio: soundStart y musicStart', () => {
  const pcm = concat(new Float32Array(SR * 3), clickTrack({ bpm: 125, seconds: 60, sr: SR }))
  const r = analyzeRhythm(pcm, SR)
  assert.ok(Math.abs(r.soundStart - 3) < 0.5 && Math.abs(r.musicStart - 3) < 2.5, `${r.soundStart} ${r.musicStart}`)
})

test('golpes en su lugar: endBeat cae en un clic (±15 ms)', () => {
  const r = analyzeRhythm(clickTrack({ bpm: 97, seconds: 60, sr: SR }), SR)
  const P = 60 / 97, k = Math.round(r.endBeat / P)
  assert.ok(Math.abs(r.endBeat - k * P) < 0.015, `${r.endBeat}`)
})

test('cambio de tempo entre inicio y final → no confiable', () => {
  const pcm = concat(clickTrack({ bpm: 92, seconds: 45, sr: SR }), clickTrack({ bpm: 116, seconds: 45, sr: SR }))
  assert.equal(analyzeRhythm(pcm, SR).reliable, false)
})
