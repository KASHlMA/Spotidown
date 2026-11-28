const test = require('node:test')
const assert = require('node:assert')
const Mel = require('../mel')
const { clickTrack } = require('./synth')
const golden = require('./fixtures/mel-golden.json')

test('el mel-espectrograma es igual al de antes de moverlo (Essentia)', () => {
  const pcm = clickTrack({ bpm: 120, seconds: 3, sr: 16000 })
  const out = new Float32Array(Mel.PATCH * Mel.BANDS)
  Mel.melFrames(pcm, 0, Mel.PATCH, out, 0)
  let max = 0
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i] - golden[i]))
  assert.ok(max < 1e-5, 'diferencia ' + max)
})
