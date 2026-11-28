// Mel-espectrograma igual al de Essentia (TensorflowInputMusiCNN): 16 kHz mono, frames de 512 /
// hop 256, Hann, espectro de potencia, 96 bandas mel (Slaney, unit_tri) y log10(1 + 10000·x).
// Lo usan el análisis de la compu (audio-analysis.js) y la detección de voz en la app (vox.js).
;(function (root) {
  const SR = 16000, FRAME = 512, HOP = 256, BANDS = 96, PATCH = 128, PATCH_HOP = 62

  // ── Banco de filtros mel (igual que Essentia MelBands slaneyMel + unit_tri) ───
  const hz2mel = f => f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27)
  const mel2hz = m => m < 15 ? m * (200 / 3) : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27))

  const NBINS  = FRAME / 2 + 1
  const FILTERS = (() => {
    const hi = hz2mel(SR / 2), step = hi / (BANDS + 1)
    const edges = Array.from({ length: BANDS + 2 }, (_, i) => mel2hz(i * step))
    const scale = (SR / 2) / (NBINS - 1)
    const out = []
    for (let i = 0; i < BANDS; i++) {
      const [f0, f1, f2] = [edges[i], edges[i + 1], edges[i + 2]]
      const area = ((f1 - f0) + (f2 - f1)) / 2
      const from = Math.ceil(f0 / scale), to = Math.floor(f2 / scale)
      const w = []
      for (let j = from; j <= to; j++) {
        const f = j * scale
        w.push((f < f1 ? (f - f0) / (f1 - f0) : (f2 - f) / (f2 - f1)) / area)
      }
      out.push({ from, w })
    }
    return out
  })()

  // Hann simétrica (Essentia: 0.5 - 0.5·cos(2πi/(N-1)))
  const WINDOW = Float32Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FRAME - 1)))

  // FFT radix-2 in-place
  const BITREV = (() => {
    const r = new Uint16Array(FRAME), bits = Math.log2(FRAME)
    for (let i = 0; i < FRAME; i++) { let x = i, y = 0; for (let b = 0; b < bits; b++) { y = (y << 1) | (x & 1); x >>= 1 } r[i] = y }
    return r
  })()
  const COS = Float64Array.from({ length: FRAME / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / FRAME))
  const SIN = Float64Array.from({ length: FRAME / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / FRAME))

  function magnitude(frame, re, im, mag) {
    for (let i = 0; i < FRAME; i++) { re[BITREV[i]] = frame[i] * WINDOW[i]; im[BITREV[i]] = 0 }
    for (let size = 2; size <= FRAME; size <<= 1) {
      const half = size >> 1, step = FRAME / size
      for (let s = 0; s < FRAME; s += size) {
        for (let k = 0; k < half; k++) {
          const a = s + k, b = a + half, c = COS[k * step], d = SIN[k * step]
          const tr = re[b] * c - im[b] * d, ti = re[b] * d + im[b] * c
          re[b] = re[a] - tr; im[b] = im[a] - ti
          re[a] += tr;        im[a] += ti
        }
      }
    }
    // MelBands de Essentia usa type='power' por defecto: espectro al cuadrado
    for (let i = 0; i < NBINS; i++) mag[i] = re[i] * re[i] + im[i] * im[i]
  }

  // Mel-espectrograma de los frames [first, first+count)
  function melFrames(pcm, first, count, out, offset) {
    const frame = new Float32Array(FRAME), re = new Float64Array(FRAME), im = new Float64Array(FRAME)
    const mag = new Float64Array(NBINS)
    for (let f = 0; f < count; f++) {
      // FrameCutter de Essentia centra el primer frame en 0
      const start = (first + f) * HOP - FRAME / 2
      for (let i = 0; i < FRAME; i++) { const k = start + i; frame[i] = k >= 0 && k < pcm.length ? pcm[k] : 0 }
      magnitude(frame, re, im, mag)
      const row = offset + f * BANDS
      for (let b = 0; b < BANDS; b++) {
        const { from, w } = FILTERS[b]
        let s = 0
        for (let j = 0; j < w.length; j++) s += mag[from + j] * w[j]
        out[row + b] = Math.log10(1 + 10000 * s)
      }
    }
  }

  const api = { SR, FRAME, HOP, BANDS, PATCH, PATCH_HOP, melFrames }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.Mel = api
})(typeof self !== 'undefined' ? self : this)
