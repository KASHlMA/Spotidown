(() => {
  if (window.__mix3) return 'ya estaba'
  const SR = 11025, HOP = 64, FPS = SR / HOP
  const cache = new Map()
  // ── Análisis: ritmo (BPM), dónde cae cada golpe y dónde empieza/termina de verdad la música ──
  async function analyze(song) {
    if (cache.has(song.path)) return cache.get(song.path)
    const p = (async () => {
      const t0 = performance.now()
      const ab = await (await fetch(toFileUrl(song.path))).arrayBuffer()
      const off = new OfflineAudioContext(1, 1, SR)
      const b = await off.decodeAudioData(ab)
      const n = b.length, ch = b.numberOfChannels, x = new Float32Array(n)
      for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / ch }
      const F = Math.floor(n / HOP), eLow = new Float32Array(F), eAll = new Float32Array(F)
      const a = 1 - Math.exp(-2 * Math.PI * 180 / SR)
      let lp = 0
      for (let f = 0; f < F; f++) {
        let sl = 0, sa = 0
        for (let i = f * HOP, e = i + HOP; i < e; i++) { lp += a * (x[i] - lp); sl += lp * lp; sa += x[i] * x[i] }
        eLow[f] = sl / HOP; eAll[f] = sa / HOP
      }
      // fuerza del golpe en cada cuadro (sube la energía, sobre todo en los bajos)
      const on = new Float32Array(F)
      for (let f = 1; f < F; f++) {
        on[f] = Math.max(0, Math.log1p(1e4 * eLow[f]) - Math.log1p(1e4 * eLow[f - 1])) +
                0.5 * Math.max(0, Math.log1p(1e4 * eAll[f]) - Math.log1p(1e4 * eAll[f - 1]))
      }
      const W = Math.round(FPS * 0.5), on2 = new Float32Array(F)
      let acc = 0
      for (let f = 0; f < F; f++) { acc += on[f]; if (f >= W) acc -= on[f - W]; on2[f] = Math.max(0, on[f] - acc / Math.min(f + 1, W)) }
      // dónde empieza y termina la música (sin silencios ni desvanecidos largos)
      const win = Math.round(FPS * 0.4), rms = []
      for (let f = 0; f + win <= F; f += win) { let s = 0; for (let k = f; k < f + win; k++) s += eAll[k]; rms.push(Math.sqrt(s / win)) }
      const med = [...rms].sort((p, q) => p - q)[Math.floor(rms.length / 2)] || 0
      const thr = med * 0.18
      const iS = rms.findIndex(v => v > thr)
      let iE = rms.length - 1
      while (iE > 0 && rms[iE] <= thr) iE--
      const start = Math.max(0, iS) * win / FPS, end = (iE + 1) * win / FPS
      // BPM por autocorrelación (70–180), con preferencia suave por ~120
      let best = 0, bestLag = 0
      const sc = []
      const lo = Math.floor(FPS * 60 / 180), hi = Math.ceil(FPS * 60 / 70)
      for (let L = lo; L <= hi; L++) {
        let s = 0
        for (let f = 0; f + L < F; f++) s += on2[f] * on2[f + L]
        const bpm = 60 * FPS / L
        s *= Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2)
        sc[L] = s
        if (s > best) { best = s; bestLag = L }
      }
      const y0 = sc[bestLag - 1] || 0, y1 = sc[bestLag], y2 = sc[bestLag + 1] || 0
      const den = y0 - 2 * y1 + y2
      const P = bestLag + (den ? 0.5 * (y0 - y2) / den : 0)   // en cuadros
      // en qué momento cae el golpe en una parte de la canción
      const phase = (t0s, t1s) => {
        const f0 = Math.floor(t0s * FPS), f1 = Math.min(F - 1, Math.floor(t1s * FPS))
        let bs = -1, bp = 0
        for (let ph = 0; ph < P; ph += 0.5) {
          let s = 0
          for (let f = f0 + ph; f < f1; f += P) s += on2[Math.round(f)]
          if (s > bs) { bs = s; bp = ph }
        }
        return (f0 + bp) / FPS
      }
      // Ritmo fino en un tramo: prueba periodos cercanos (±5%, pasos de 0.05%) y fases, y se queda
      // con el que más golpes junta. Mezclar 16 golpes pide un error menor a ~0.3%
      const local = (t0s, t1s) => {
        const f0 = Math.floor(t0s * FPS), f1 = Math.min(F - 1, Math.floor(t1s * FPS))
        let bs = -1, bP = P, bph = 0
        for (const mult of [1, 0.5, 2]) {
          const base = P * mult
          if (60 * FPS / base < 60 || 60 * FPS / base > 200) continue
          for (let q = 0.95; q <= 1.05; q += 0.0005) {
            const Pq = base * q
            for (let ph = 0; ph < Pq; ph += 1) {
              let sum = 0, k = 0
              for (let fr = f0 + ph; fr < f1; fr += Pq, k++) { const i = Math.round(fr); sum += on2[i] + 0.5 * (on2[i - 1] || 0) + 0.5 * (on2[i + 1] || 0) }
              const sNorm = sum / Math.max(1, k) * (mult === 1 ? 1 : 0.85)
              if (sNorm > bs) { bs = sNorm; bP = Pq; bph = ph }
            }
          }
        }
        // fase a medio cuadro
        return { period: bP / FPS, beat: (f0 + bph) / FPS, bpm: 60 * FPS / bP }
      }
      // Dónde termina el GOLPE (batería y bajos), no el sonido: si al final sólo hablan, eso no cuenta.
      // Cada tramo de 4 golpes es "música" si sus golpes caen parejo y trae bajos de verdad
      const lows = []
      for (let f = 0; f + win <= F; f += win) { let s2 = 0; for (let k = f; k < f + win; k++) s2 += eLow[k]; lows.push(s2 / win) }
      const medLow = [...lows].sort((p, q) => p - q)[Math.floor(lows.length / 2)] || 0
      const rhythmic = f0 => {
        const Wn = Math.round(4 * P)
        if (f0 < 0 || f0 + Wn >= F) return false
        let low = 0, tot = 0
        for (let k = f0; k < f0 + Wn; k++) { low += eLow[k]; tot += on2[k] }
        if (low / Wn < medLow * 0.3) return false
        let bs2 = 0
        for (let ph = 0; ph < P; ph++) { let sm = 0; for (let k = 0; k < 4; k++) sm += on2[Math.round(f0 + ph + k * P)] || 0; if (sm > bs2) bs2 = sm }
        return (bs2 / 4) / (tot / Wn + 1e-9) > 2.2
      }
      let fEnd = Math.floor(end * FPS) - Math.round(4 * P), miss = 0, musicEnd = end
      while (fEnd > Math.floor(end * FPS) - FPS * 60 && fEnd > 0) {
        if (rhythmic(fEnd)) { musicEnd = Math.min(end, (fEnd + 4 * P) / FPS); break }
        fEnd -= Math.round(P); miss++
      }
      let fSt = Math.floor(start * FPS), musicStart = start
      while (fSt < Math.floor(start * FPS) + FPS * 30) { if (rhythmic(fSt)) { musicStart = fSt / FPS; break } fSt += Math.round(P) }
      const E = local(Math.max(0, musicEnd - 30), musicEnd), S = local(musicStart, Math.min(end, musicStart + 30))
      return { bpm: 60 * FPS / P, period: P / FPS, start, end: musicEnd, soundEnd: end, musicStart, dur: n / SR,
        endBeat: E.beat, endPeriod: E.period, endBpm: E.bpm, startBeat: S.beat, startPeriod: S.period, startBpm: S.bpm,
        ms: Math.round(performance.now() - t0) }
    })()
    cache.set(song.path, p)
    p.catch(() => cache.delete(song.path))
    return p
  }

  // ── Audio: una "tornamesa" extra para la que se va, con eco ──
  const deck = new Audio()
  const dSrc = audioCtx.createMediaElementSource(deck)
  const outEq = audioCtx.createBiquadFilter(), outGain = audioCtx.createGain()
  outEq.type = 'lowshelf'; outEq.frequency.value = 220; outGain.gain.value = 0
  const outHp = audioCtx.createBiquadFilter(); outHp.type = 'highpass'; outHp.frequency.value = 20; outHp.Q.value = 0.7
  dSrc.connect(outEq); outEq.connect(outHp); outHp.connect(outGain); outGain.connect(gainNode)
  const send = audioCtx.createGain(), delay = audioCtx.createDelay(3), fb = audioCtx.createGain(), echoLp = audioCtx.createBiquadFilter()
  send.gain.value = 0; fb.gain.value = 0.45; echoLp.type = 'lowpass'; echoLp.frequency.value = 2500
  outEq.connect(send); send.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(echoLp); echoLp.connect(gainNode)
  const inEq = audioCtx.createBiquadFilter(), inGain = audioCtx.createGain()
  inEq.type = 'lowshelf'; inEq.frequency.value = 220
  srcNode.disconnect(); srcNode.connect(inEq); inEq.connect(inGain); inGain.connect(analyser)
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const once = (el, ev) => new Promise(r => el.addEventListener(ev, r, { once: true }))
  let busy = false, plan = null, log = []
  const L = m => { log.push(m); log = log.slice(-30) }

  function makePlan(A, B, songA, songB) {
    let m = 1, err = 9
    for (const k of [0.5, 1, 2]) { const e = Math.abs(A.endBpm / (B.startBpm * k) - 1); if (e < err) { err = e; m = k } }
    const rate = A.endBpm / (B.startBpm * m)
    const ok = Math.abs(rate - 1) <= 0.07
    const PA = A.endPeriod
    const beatA = t => A.endBeat + Math.floor((t - A.endBeat) / PA) * PA   // golpe de A antes de t
    const mode = window.__mixMode || 'A'
    const cut = () => {
      // C: corte de 1 compás. La vieja se aleja con filtro y eco; la nueva cae completa en el golpe
      const mixStart = beatA(A.end - 4 * PA)
      return { ok: false, mode: 'C', rate: 1, m: 1, mixStart, mixLen: 4 * PA, cueShift: 4 * PA, bkB: B.startBeat, PB: B.startPeriod }
    }
    if (mode === 'C' || !ok) return cut()
    // A: sólo donde no se enciman las voces. La vieja tiene que haber dejado de cantar antes de
    // que empiece a cantar la nueva
    const vA = window.__vox?.[songA.title], vB = window.__vox?.[songB.title]
    if (!vA || !vB) return cut()
    const ctr = (v, i) => v.off + i * v.hop
    let aVoxEnd = 0
    v: for (let i = vA.voice.length - 1; i >= 0; i--) if (vA.voice[i] > 0.5 && ctr(vA, i) <= A.end) { aVoxEnd = ctr(vA, i) + 1; break v }
    let bVoxStart = B.dur
    for (let i = 0; i < vB.voice.length; i++) if (vB.voice[i] > 0.5 && ctr(vB, i) >= B.startBeat) { bVoxStart = ctr(vB, i) - 1; break }
    // la nueva puede entrar desde su intro (aunque todavía no traiga batería), siguiendo sus golpes hacia atrás
    const PBm = B.startPeriod / m
    const bk0 = B.startBeat - Math.floor((B.startBeat - B.start - 2.5) / PBm) * PBm
    const lead = (bVoxStart - bk0) / rate        // segundos (en tiempo de la vieja) antes de que cante la nueva
    let t0 = Math.max(aVoxEnd - lead + 0.3, A.end - 64 * PA)
    t0 = A.endBeat + Math.ceil((t0 - A.endBeat) / PA) * PA
    let beats = Math.floor((A.end - t0) / PA / 4) * 4
    const info = `voz de la vieja hasta ${aVoxEnd.toFixed(0)} s, la nueva canta a los ${bVoxStart.toFixed(0)} s`
    if (beats < 8) { const c = cut(); c.why = info + ' → no hay hueco, corte'; return c }
    t0 = beatA(A.end - beats * PA)
    return { ok, mode: 'A', rate, m, mixStart: t0, mixLen: beats * PA, bkB: bk0, PB: PBm, why: info + ` → mezcla de ${beats} golpes` }
    // ritmos distintos: la que se va suelta un eco y la nueva entra en el golpe
    return { ok, rate: 1, m: 1, mixStart: beatA(A.end - 2 * PA), mixLen: 2 * PA, bkB: B.startBeat, PB: B.startPeriod }
  }

  async function run(A, B) {
    busy = true
    const pl = plan
    try {
      // 1. La que suena pasa a la tornamesa extra sin que se note
      deck.src = audio.src; deck.playbackRate = 1
      deck.currentTime = audio.currentTime + 0.2
      outGain.gain.value = 0; send.gain.value = 0; outEq.gain.value = 0
      await deck.play()
      for (let i = 0; i < 5; i++) {
        const off = deck.currentTime - audio.currentTime
        if (Math.abs(off) < 0.008) break
        deck.currentTime = deck.currentTime - off
        await once(deck, 'seeked'); await wait(80)
      }
      L('relevo ' + Math.round((deck.currentTime - audio.currentTime) * 1000) + ' ms')
      let now = audioCtx.currentTime
      outGain.gain.setValueAtTime(0, now); outGain.gain.linearRampToValueAtTime(1, now + 0.06)
      inGain.gain.setValueAtTime(1, now); inGain.gain.linearRampToValueAtTime(0, now + 0.06)
      await wait(120)
      // 2. La nueva se carga en silencio y se pone a tiempo con los golpes
      inEq.gain.value = pl.mode === 'C' ? 0 : -26
      nextSong()
      await once(audio, 'playing')
      audio.preservesPitch = true
      audio.playbackRate = pl.rate
      const PA = A.endPeriod
      let mixStart = pl.mixStart
      while (mixStart - deck.currentTime < 0.6) mixStart += PA
      let bk = pl.bkB
      const cs = pl.cueShift || 0
      while (bk < (mixStart + cs - deck.currentTime) * pl.rate + 0.3) bk += pl.PB
      const want = () => bk - (mixStart + cs - deck.currentTime) * pl.rate
      for (let i = 0; i < 5; i++) {
        const e = audio.currentTime - want()
        if (Math.abs(e) < 0.008) break
        audio.currentTime = audio.currentTime - e
        await once(audio, 'seeked'); await wait(60)
      }
      L('después de brincar: ' + Math.round((audio.currentTime - want()) * 1000) + ' ms')
      // "Mano en el disco": se acelera o frena tantito para quedar exacto en el golpe y así se
      // mantiene amarrada hasta que termina la mezcla
      const T0 = pl.mixLen
      let lockErr = []
      const lock = (async () => {
        while (busy && deck.currentTime < mixStart + T0 && !deck.paused) {
          const e = audio.currentTime - want()
          const nudge = Math.max(-0.04, Math.min(0.04, e * 0.9))
          audio.playbackRate = pl.rate - nudge
          if (deck.currentTime >= mixStart) lockErr.push(Math.abs(e))
          await wait(60)
        }
        audio.playbackRate = pl.rate
      })()
      for (let i = 0; i < 40 && deck.currentTime < mixStart - 0.1; i++) await wait(50)
      L('al arrancar la mezcla: ' + Math.round((audio.currentTime - want()) * 1000) + ' ms')
      // 3. Esperar el golpe de arranque
      while (deck.currentTime < mixStart - 0.03) await wait(10)
      now = audioCtx.currentTime + Math.max(0, mixStart - deck.currentTime)
      const T = pl.mixLen
      if (pl.ok) {
        // Como la mezcla de Spotify (16 compases):
        //  · la nueva entra con todo su volumen pero SIN bajos (se oyen su voz y su melodía)
        //  · a la mitad, en un solo golpe, se intercambian los bajos ("bass swap")
        //  · de ahí la vieja baja de volumen y un filtro le va quitando cuerpo hasta irse
        const mid = now + T / 2, sw = 0.03
        inEq.gain.cancelScheduledValues(now); inEq.gain.setValueAtTime(-30, now)
        inEq.gain.setValueAtTime(-30, mid - sw); inEq.gain.linearRampToValueAtTime(0, mid)
        // sube pareja (en decibeles) de casi nada a completa durante la primera mitad, sin bajos
        const dbCurve = (a, b, n = 64) => Float32Array.from({ length: n }, (_, i) => 10 ** ((a + (b - a) * Math.sin((i / (n - 1)) * Math.PI / 2)) / 20))
        inGain.gain.cancelScheduledValues(now); inGain.gain.setValueCurveAtTime(dbCurve(-40, 0), now, T / 2 - 0.05); inGain.gain.setValueAtTime(1, mid)
        outEq.gain.cancelScheduledValues(now); outEq.gain.setValueAtTime(0, now)
        outEq.gain.setValueAtTime(0, mid - sw); outEq.gain.linearRampToValueAtTime(-30, mid)
        outGain.gain.cancelScheduledValues(now); outGain.gain.setValueAtTime(1, now); outGain.gain.setValueAtTime(1, mid)
        outGain.gain.setValueCurveAtTime(Float32Array.from({ length: 64 }, (_, i) => 10 ** ((-40 * (i / 63) ** 1.5) / 20)), mid, T / 2)
        outGain.gain.setValueAtTime(0, now + T + 0.01)
        outHp.frequency.cancelScheduledValues(now); outHp.frequency.setValueAtTime(20, now); outHp.frequency.setValueAtTime(20, mid)
        outHp.frequency.exponentialRampToValueAtTime(1200, now + T)
        L(`mezcla a ${A.endBpm.toFixed(1)} bpm (la nueva va a ${(pl.rate * 100).toFixed(1)}%)`)
      } else {
        // Corte de 1 compás: 4 golpes en que la vieja se "aleja" (filtro), en el último golpe
        // suelta un eco y la nueva cae completa justo en el siguiente "uno"
        delay.delayTime.value = PA / 2; fb.gain.value = 0.5
        outHp.frequency.cancelScheduledValues(now); outHp.frequency.setValueAtTime(20, now); outHp.frequency.exponentialRampToValueAtTime(1500, now + T)
        outGain.gain.cancelScheduledValues(now); outGain.gain.setValueAtTime(1, now); outGain.gain.setValueAtTime(1, now + T - PA)
        outGain.gain.linearRampToValueAtTime(0, now + T)
        send.gain.cancelScheduledValues(now); send.gain.setValueAtTime(0, now); send.gain.setValueAtTime(0, now + T - PA)
        send.gain.linearRampToValueAtTime(1, now + T - PA * 0.5); send.gain.linearRampToValueAtTime(0, now + T)
        // la nueva va subiendo debajo (sin bajos) mientras la vieja se aleja, y en el golpe ya está completa
        inEq.gain.cancelScheduledValues(now); inEq.gain.setValueAtTime(-24, now); inEq.gain.setValueAtTime(-24, now + T - 0.02); inEq.gain.linearRampToValueAtTime(0, now + T)
        inGain.gain.cancelScheduledValues(now)
        inGain.gain.setValueCurveAtTime(Float32Array.from({ length: 64 }, (_, i) => 10 ** ((-40 + 34 * (i / 63) ** 0.7) / 20)), now, T - 0.02)
        inGain.gain.linearRampToValueAtTime(1, now + T)
        L(`corte en el golpe a ${A.endBpm.toFixed(0)} bpm`)
      }
      await wait((T + 0.3) * 1000)
      await lock
      if (lockErr.length) L('durante la mezcla: ' + Math.round(lockErr.reduce((a, b) => a + b, 0) / lockErr.length * 1000) + ' ms en promedio')
      deck.pause(); deck.removeAttribute('src'); outHp.frequency.cancelScheduledValues(0); outHp.frequency.value = 20; outEq.gain.cancelScheduledValues(0); outEq.gain.value = 0
      // la nueva regresa poco a poco a su velocidad normal
      for (let i = 1; i <= 20 && pl.rate !== 1; i++) { audio.playbackRate = pl.rate + (1 - pl.rate) * i / 20; await wait(250) }
      audio.playbackRate = 1
    } catch (e) {
      L('error ' + e.message)
      inGain.gain.cancelScheduledValues(0); inGain.gain.value = 1; outGain.gain.value = 0; inEq.gain.value = 0
    } finally { busy = false; plan = null }
  }

  let lastSong = null, info = {}
  setInterval(() => {
    if (busy || audio.paused || !currentSong) return
    const ni = upcoming(1)[0]
    if (ni == null) return
    const songB = filtered[ni]
    if (currentSong !== lastSong) { lastSong = currentSong; plan = null; info = {} }
    if (!info.A) { info.A = 'cargando'; analyze(currentSong).then(r => { info.A = r }, e => { info.A = null; L('análisis falló ' + e.message) }) }
    if (info.Bsong !== songB) { info.Bsong = songB; info.B = 'cargando'; analyze(songB).then(r => { if (info.Bsong === songB) info.B = r }, () => {}) }
    if (typeof info.A !== 'object' || typeof info.B !== 'object' || !info.A || !info.B) return
    if (!plan) { plan = makePlan(info.A, info.B, currentSong, songB); L('plan ' + plan.mode + ': ' + (plan.why || '')) }
    if (audio.currentTime >= plan.mixStart - 2.5) run(info.A, info.B)
  }, 100)

  window.__mix3 = {
    log: () => log, analyze,
    info: () => ({ A: info.A, B: info.B, plan, now: currentSong?.title, next: info.Bsong?.title }),
    test: () => { if (!plan) return 'todavía analizando'; audio.currentTime = Math.max(0, plan.mixStart - 8); return 'mezcla en 8 s: ' + plan.mode + ' — ' + (plan.why || '') },
  }
  return 'listo'
})()
