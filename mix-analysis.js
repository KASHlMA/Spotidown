// Análisis para las mezclas: a partir del audio (mono, 11 025 Hz) saca el ritmo al principio y al
// final de la canción, dónde cae cada golpe, dónde empieza/termina el sonido y dónde termina el
// GOLPE (si al final sólo hablan, eso no cuenta como música). Sin dependencias: corre igual en el
// navegador (global MixAnalysis) y en Node (pruebas).
;(function (root) {
  const SR = 11025, HOP = 64, FPS = SR / HOP

  // ritmo a la octava 85–170 (para comparar canciones a medio o doble tiempo)
  const fold = bpm => { let v = bpm; while (v < 85) v *= 2; while (v > 170) v /= 2; return v }
  const median = a => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)] || 0

  function analyzeRhythm(pcm, sr = SR) {
    if (sr !== SR) throw new Error('analyzeRhythm espera audio a ' + SR + ' Hz')
    const n = pcm.length, F = Math.floor(n / HOP)
    // Energía por cuadro: bajos (< 180 Hz, filtro de un polo) y banda completa
    const eLow = new Float32Array(F), eAll = new Float32Array(F)
    const a = 1 - Math.exp(-2 * Math.PI * 180 / SR)
    let lp = 0
    for (let f = 0; f < F; f++) {
      let sl = 0, sa = 0
      for (let i = f * HOP, e = i + HOP; i < e; i++) { const x = pcm[i]; lp += a * (x - lp); sl += lp * lp; sa += x * x }
      eLow[f] = sl / HOP; eAll[f] = sa / HOP
    }
    // Fuerza del golpe: cuánto sube la energía (sobre todo en los bajos), sin la media móvil de 0.5 s
    const on = new Float32Array(F)
    for (let f = 1; f < F; f++) {
      on[f] = Math.max(0, Math.log1p(1e4 * eLow[f]) - Math.log1p(1e4 * eLow[f - 1])) +
              0.5 * Math.max(0, Math.log1p(1e4 * eAll[f]) - Math.log1p(1e4 * eAll[f - 1]))
    }
    const W = Math.round(FPS * 0.5), on2 = new Float32Array(F)
    let acc = 0
    for (let f = 0; f < F; f++) { acc += on[f]; if (f >= W) acc -= on[f - W]; on2[f] = Math.max(0, on[f] - acc / Math.min(f + 1, W)) }

    // Dónde empieza y termina el sonido (ventanas de 0.4 s, umbral 18 % de la mediana)
    const win = Math.round(FPS * 0.4), rms = [], lows = []
    for (let f = 0; f + win <= F; f += win) {
      let s = 0, sl = 0
      for (let k = f; k < f + win; k++) { s += eAll[k]; sl += eLow[k] }
      rms.push(Math.sqrt(s / win)); lows.push(sl / win)
    }
    const thr = median(rms) * 0.18
    const iS = Math.max(0, rms.findIndex(v => v > thr))
    let iE = rms.length - 1
    while (iE > 0 && rms[iE] <= thr) iE--
    const soundStart = iS * win / FPS, soundEnd = Math.min(n / SR, (iE + 1) * win / FPS)

    // Autocorrelación 70–180 BPM con preferencia suave por ~120. Un periodo que cae entre dos casillas
    // reparte su fuerza en las dos (y perdía contra uno falso que cae justo en una, p. ej. 83 en vez
    // de 125 en el "um-pá" de banda): se compara cada casilla sumándole su vecina más fuerte
    const lo = Math.floor(FPS * 60 / 180), hi = Math.ceil(FPS * 60 / 70)
    const autocorr = (f0, f1) => {
      const raw = []
      for (let L = lo - 1; L <= hi + 1; L++) {
        let s = 0
        for (let f = f0; f + L < f1; f++) s += on2[f] * on2[f + L]
        raw[L] = s
      }
      const sc = []
      let bestLag = lo, best = -1
      for (let L = lo; L <= hi; L++) {
        sc[L] = (raw[L] + Math.max(raw[L - 1], raw[L + 1])) * Math.exp(-0.5 * (Math.log2(60 * FPS / L / 120) / 0.9) ** 2)
        if (sc[L] > best) { best = sc[L]; bestLag = L }
      }
      return { sc, bestLag }
    }
    const { sc, bestLag } = autocorr(0, F)
    const y0 = sc[bestLag - 1] || 0, y1 = sc[bestLag], y2 = sc[bestLag + 1] || 0, den = y0 - 2 * y1 + y2
    const P = bestLag + (den ? 0.5 * (y0 - y2) / den : 0)   // periodo en cuadros

    // ¿Este tramo de 4 golpes es música? golpes parejos y bajos de verdad
    const medLow = median(lows)
    const rhythmic = f0 => {
      const Wn = Math.round(4 * P)
      if (f0 < 0 || f0 + Wn >= F) return false
      let low = 0, tot = 0
      for (let k = f0; k < f0 + Wn; k++) { low += eLow[k]; tot += on2[k] }
      if (low / Wn < medLow * 0.3) return false
      let crest = 0
      for (let ph = 0; ph < P; ph++) {
        let s = 0
        for (let k = 0; k < 4; k++) s += on2[Math.round(f0 + ph + k * P)] || 0
        if (s > crest) crest = s
      }
      return (crest / 4) / (tot / Wn + 1e-9) > 2.2
    }
    let musicEnd = soundEnd
    for (let f = Math.floor(soundEnd * FPS) - Math.round(4 * P), stop = f - FPS * 60; f > Math.max(0, stop); f -= Math.round(P)) {
      if (rhythmic(f)) { musicEnd = Math.min(soundEnd, (f + 4 * P) / FPS); break }
    }
    let musicStart = soundStart
    for (let f = Math.floor(soundStart * FPS), stop = f + FPS * 30; f < Math.min(F, stop); f += Math.round(P)) {
      if (rhythmic(f)) { musicStart = f / FPS; break }
    }

    // Ritmo fino en un tramo: periodos ±5 % en pasos de 0.05 % (×1, ×½, ×2) y todas las fases.
    // Para empatar 16 golpes hace falta un error menor a ~0.3 %
    // El periodo aproximado se saca del mismo tramo (si la canción cambia de tempo, el del principio
    // y el del final son distintos y no deben quedar atados al global)
    const coarse = (f0, f1) => autocorr(f0, f1).bestLag
    const local = (t0, t1) => {
      const f0 = Math.floor(t0 * FPS), f1 = Math.min(F - 1, Math.floor(t1 * FPS))
      // candidatos: el ritmo del tramo y el de toda la canción, a su tempo, al doble y a la mitad.
      // Se califican con la misma preferencia por ~120 (si no, el pulso lento, que sólo pega en los
      // golpes fuertes, promediaba más y ganaba: 61 en lugar de 125)
      const Pc = coarse(f0, f1)
      let bs = -1, bP = Pc, bph = 0
      const bases = []
      for (const b0 of [Pc, P]) for (const mult of [1, 0.5, 2]) {
        const base = b0 * mult, bpm = 60 * FPS / base
        if (bpm >= 60 && bpm <= 200 && !bases.some(x => Math.abs(x / base - 1) < 0.02)) bases.push(base)
      }
      for (const base of bases) {
        const w = Math.exp(-0.5 * (Math.log2(60 * FPS / base / 120) / 0.9) ** 2)
        for (let q = 0.95; q <= 1.05; q += 0.0005) {
          const Pq = base * q
          for (let ph = 0; ph < Pq; ph++) {
            let sum = 0, k = 0
            for (let fr = f0 + ph; fr < f1; fr += Pq, k++) { const i = Math.round(fr); sum += on2[i] + 0.5 * (on2[i - 1] || 0) + 0.5 * (on2[i + 1] || 0) }
            const s = sum / Math.max(1, k) * w
            if (s > bs) { bs = s; bP = Pq; bph = ph }
          }
        }
      }
      return { period: bP / FPS, beat: (f0 + bph) / FPS, bpm: 60 * FPS / bP }
    }
    const E = local(Math.max(0, musicEnd - 30), musicEnd)
    const S = local(musicStart, Math.min(musicEnd, musicStart + 30))
    return {
      bpm: 60 * FPS / P, dur: n / SR, soundStart, soundEnd, musicStart, musicEnd,
      startBeat: S.beat, startPeriod: S.period, startBpm: S.bpm,
      endBeat: E.beat, endPeriod: E.period, endBpm: E.bpm,
      reliable: Math.abs(fold(S.bpm) / fold(E.bpm) - 1) < 0.01,
    }
  }

  // ── Tono (para que no choquen, p. ej., la tuba de una con los acordes de la otra) ──
  // Cromagrama (FFT 4096, 80–2000 Hz → 12 notas) contra los perfiles de Krumhansl-Kessler en las 24
  // tonalidades; la mejor se da en notación Camelot (8B = Do mayor, 8A = La menor…)
  const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
  const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
  function fft(re, im) {
    const n = re.length
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang)
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t
        }
      }
    }
  }
  const corr = (x, y) => {
    const mx = x.reduce((a, b) => a + b) / 12, my = y.reduce((a, b) => a + b) / 12
    let s = 0, sx = 0, sy = 0
    for (let i = 0; i < 12; i++) { s += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2 }
    return s / Math.sqrt(sx * sy || 1)
  }
  // número Camelot de una tonalidad mayor por su nota (C=0): C=8, G=9, F=7…
  const camelotNum = pc => ((pc * 7) % 12 + 7) % 12 + 1
  function detectKey(pcm, sr = SR) {
    const N = 4096, HOPK = 2048, bin = sr / N
    const chroma = new Float64Array(12), win = new Float32Array(N)
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)
    const pcOf = new Int8Array(N / 2).fill(-1)
    for (let k = 1; k < N / 2; k++) { const f = k * bin; if (f >= 80 && f <= 2000) pcOf[k] = ((Math.round(12 * Math.log2(f / 440)) + 69) % 12 + 12) % 12 }
    const re = new Float64Array(N), im = new Float64Array(N)
    for (let s0 = 0; s0 + N <= pcm.length; s0 += HOPK) {
      for (let i = 0; i < N; i++) { re[i] = pcm[s0 + i] * win[i]; im[i] = 0 }
      fft(re, im)
      for (let k = 1; k < N / 2; k++) if (pcOf[k] >= 0) chroma[pcOf[k]] += Math.sqrt(re[k] * re[k] + im[k] * im[k])
    }
    const c = Array.from(chroma), res = []
    for (let t = 0; t < 12; t++) {
      const rot = i => c[(i + t) % 12]
      const x = Array.from({ length: 12 }, (_, i) => rot(i))
      res.push({ r: corr(x, MAJOR), camelot: camelotNum(t) + 'B' })
      res.push({ r: corr(x, MINOR), camelot: camelotNum((t + 3) % 12) + 'A' })   // relativa mayor: +3 semitonos
    }
    res.sort((p, q) => q.r - p.r)
    return { camelot: res[0].camelot, confidence: res[0].r - res[1].r }
  }

  const api = { SR, analyzeRhythm, fold, detectKey }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.MixAnalysis = api
})(typeof self !== 'undefined' ? self : this)
