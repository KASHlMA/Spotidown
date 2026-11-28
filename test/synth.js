// Señales de prueba para el análisis de mezclas
const NOTES = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 }

// Bombo (seno de 60 Hz con caída de 80 ms) + clic en cada golpe
function clickTrack({ bpm, seconds, sr, startAt = 0, bassHz = 60 }) {
  const n = Math.round(seconds * sr), x = new Float32Array(n), P = 60 / bpm
  for (let t = startAt; t < seconds; t += P) {
    const i0 = Math.round(t * sr)
    for (let k = 0; k < sr * 0.15 && i0 + k < n; k++) {
      const s = k / sr
      x[i0 + k] += 0.8 * Math.sin(2 * Math.PI * bassHz * s) * Math.exp(-s / 0.08) + (k < 40 ? 0.3 * (1 - k / 40) : 0)
    }
  }
  return x
}

// Ruido "tipo voz": filtrado 300–3000 Hz, sin golpes parejos
function noise({ seconds, sr, level = 0.3, seed = 1 }) {
  const n = Math.round(seconds * sr), x = new Float32Array(n)
  let r = seed, lp = 0, hp = 0, prev = 0
  const aL = 1 - Math.exp(-2 * Math.PI * 3000 / sr), aH = Math.exp(-2 * Math.PI * 300 / sr)
  for (let i = 0; i < n; i++) {
    r = (r * 1103515245 + 12345) % 2147483648
    const w = r / 2147483648 * 2 - 1
    lp += aL * (w - lp)
    hp = aH * (hp + lp - prev); prev = lp
    // sílabas: el volumen sube y baja sin ritmo fijo
    const env = 0.5 + 0.5 * Math.sin(i / sr * 2 * Math.PI * (3.1 + Math.sin(i / sr * 0.7)))
    x[i] = level * hp * env * 3
  }
  return x
}

// Acorde: senos con 3 armónicos (octava 4)
function chord({ notes, seconds, sr }) {
  const n = Math.round(seconds * sr), x = new Float32Array(n)
  for (const name of notes) {
    const f = 261.63 * 2 ** (NOTES[name] / 12)
    for (let h = 1; h <= 3; h++) for (let i = 0; i < n; i++) x[i] += 0.15 / h * Math.sin(2 * Math.PI * f * h * i / sr)
  }
  return x
}

function concat(...arrs) {
  const out = new Float32Array(arrs.reduce((a, b) => a + b.length, 0))
  let o = 0
  for (const a of arrs) { out.set(a, o); o += a.length }
  return out
}

module.exports = { clickTrack, noise, chord, concat }
