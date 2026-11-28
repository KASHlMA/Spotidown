const test = require('node:test')
const assert = require('node:assert')
const { voiceSpan } = require('../vox')

// parches cada 1 s con centro en from + 1 + i
const tl = { hop: 1, off: 1, parts: [
  { from: 0, to: 60, voice: Array.from({ length: 59 }, (_, i) => (i >= 20 && i < 50 ? 0.9 : 0.1)) },   // canta de ~21 a ~50 s
  { from: 140, to: 200, voice: Array.from({ length: 59 }, (_, i) => (i < 10 ? 0.9 : 0.1)) },          // canta de ~141 a ~150 s
] }

test('última voz antes del final: termina ~1 s después del último parche con voz', () => {
  assert.ok(Math.abs(voiceSpan(tl).lastVoiceBefore(200) - 151) < 0.01)
})
test('primera voz desde el inicio', () => {
  assert.ok(Math.abs(voiceSpan(tl).firstVoiceAfter(0) - 20) < 0.01)
})
test('sin voz analizada después de t dentro del tramo: el fin del tramo (conservador)', () => {
  assert.equal(voiceSpan(tl).firstVoiceAfter(55), 60)
})
test('t fuera de lo analizado: se supone que ahí cantan', () => {
  assert.equal(voiceSpan(tl).lastVoiceBefore(100), 100)
  assert.equal(voiceSpan(tl).firstVoiceAfter(100), 100)
})
