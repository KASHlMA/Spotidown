// Decide cómo mezclar dos canciones (con lo que midió mix-analysis.js y dónde cantan) y en qué orden
// van las de un bloque de DJ Nat. Sin dependencias: global MixPlan en el navegador, module en Node.
;(function (root) {
  // Tonos que combinan en la rueda Camelot: el mismo, uno arriba o abajo (misma letra) o su relativo
  function camelotCompatible(a, b) {
    const pa = /^(\d+)([AB])$/.exec(a || ''), pb = /^(\d+)([AB])$/.exec(b || '')
    if (!pa || !pb) return false
    const na = +pa[1], nb = +pb[1]
    if (pa[2] === pb[2]) { const d = Math.abs(na - nb) % 12; return d === 0 || d === 1 || d === 11 }
    return na === nb
  }

  // ── Qué transición hacer entre la que suena (A) y la siguiente (B) ──
  // A · mezcla larga: ritmos confiables y parecidos (≤ 7 %, también a medio o doble tiempo) y un
  //     hueco en que la vieja ya no canta y la nueva todavía no (nunca dos voces encimadas)
  // C · corte en el golpe: se conoce el ritmo de la vieja pero no hay hueco o no combinan
  // fade · respaldo sin análisis: suave, sin empatar golpes
  // none · álbum que se pega (en vivo, conceptual): se deja tal cual
  const FADE = 6, MAX_BEATS = 64, MIN_BEATS = 8, MAX_SHARE = 0.4, MAX_DIFF = 0.07

  function choosePlan(A, B, opts = {}) {
    if (opts.gapless) return { mode: 'none', why: 'álbum que se pega' }
    const a = A?.rhythm, b = B?.rhythm
    if (!a) return { mode: 'fade', mixStart: null, mixLen: FADE, rate: 1, cutAt: null, why: 'sin análisis' }
    const fade = why => ({ mode: 'fade', mixStart: Math.max(0, a.soundEnd - FADE), mixLen: Math.min(FADE, a.soundEnd), rate: 1, cutAt: a.soundEnd, why })
    const PA = a.endPeriod
    const beatA = t => a.endBeat + Math.floor((t - a.endBeat) / PA + 1e-6) * PA   // golpe de A en o antes de t
    const end = beatA(a.musicEnd)
    const cut = why => {
      const mixStart = end - 4 * PA
      if (mixStart < 0) return fade(why + ', canción muy corta')
      return { mode: 'C', mixStart, mixLen: 4 * PA, PA, rate: 1, cueShift: 4 * PA,
        bkB: b ? b.startBeat : 0, PB: b ? b.startPeriod : PA, cutAt: a.musicEnd, why }
    }
    if (!b) return cut('sin análisis de la siguiente')
    let m = 1, err = Infinity
    for (const k of [0.5, 1, 2]) { const e = Math.abs(a.endBpm / (b.startBpm * k) - 1); if (e < err) { err = e; m = k } }
    const rate = a.endBpm / (b.startBpm * m)
    if (!a.reliable || !b.reliable) return cut('ritmo no confiable')
    if (Math.abs(rate - 1) > MAX_DIFF) return cut(`ritmos ${a.endBpm.toFixed(0)} y ${b.startBpm.toFixed(0)} no combinan`)
    if (!A.voice || !B.voice) return cut('sin datos de voz')
    // La nueva puede entrar desde su intro (aunque todavía no traiga batería): sus golpes hacia atrás
    const PB = b.startPeriod / m
    const bkB = b.startBeat - Math.floor((b.startBeat - b.soundStart) / PB + 1e-6) * PB
    const lastV = A.voice.lastVoiceBefore(a.musicEnd)
    const firstV = B.voice.firstVoiceAfter(bkB)
    const lead = (firstV - bkB) / rate   // tiempo (de la vieja) desde que entra la nueva hasta que canta
    const maxLen = Math.min(MAX_BEATS * PA, MAX_SHARE * a.dur, MAX_SHARE * b.dur / rate)
    const t0 = Math.max(lastV - lead + 0.3, end - maxLen, 0)
    const beats = Math.floor((end - t0) / PA / 4 + 1e-6) * 4
    const tono = A.key && B.key && !camelotCompatible(A.key.camelot, B.key.camelot) ? `, tono no combina (${A.key.camelot}/${B.key.camelot})` : ''
    if (beats < MIN_BEATS) return cut('las voces se enciman' + tono)
    return { mode: 'A', mixStart: end - beats * PA, mixLen: beats * PA, PA, rate, m, cueShift: 0, bkB, PB, cutAt: a.musicEnd,
      why: `mezcla de ${beats} golpes${tono}` }
  }

  // ── Orden de un bloque de DJ Nat ──
  // Qué tan bien se mezclan A → B: larga 3, corte 1, sin análisis 0; +1 si el tono combina y +0.5 si
  // los ritmos casi no se tienen que ajustar (< 3 %)
  function pairScore(A, B) {
    if (!A?.rhythm || !B?.rhythm) return 0
    const p = choosePlan(A, B)
    let s = p.mode === 'A' ? 3 : p.mode === 'C' ? 1 : 0
    if (A.key && B.key && camelotCompatible(A.key.camelot, B.key.camelot)) s += 1
    if (p.mode === 'A' && Math.abs(p.rate - 1) < 0.03) s += 0.5
    return s
  }

  // Mismas canciones, en el orden que más mezclas buenas da: se arma pegando a cada una la que mejor
  // le sigue y luego se prueba intercambiar pares mientras mejore. Las que no tienen análisis, al final
  function orderBlock(songs, infoOf, { keepFirst = false } = {}) {
    if (songs.length < 3) return [...songs]
    const known = [], unknown = []
    songs.forEach((s, i) => ((keepFirst && i === 0) || infoOf(s) ? known : unknown).push(s))
    const memo = new Map()
    const score = (x, y) => {
      const k = known.indexOf(x) + ',' + known.indexOf(y)
      if (!memo.has(k)) memo.set(k, pairScore(infoOf(x), infoOf(y)))
      return memo.get(k)
    }
    const total = list => list.slice(1).reduce((acc, y, i) => acc + score(list[i], y), 0)
    const greedy = first => {
      const out = [first], left = known.filter(s => s !== first)
      while (left.length) {
        const last = out[out.length - 1]
        let bi = 0
        for (let i = 1; i < left.length; i++) if (score(last, left[i]) > score(last, left[bi])) bi = i
        out.push(left.splice(bi, 1)[0])
      }
      return out
    }
    let best = keepFirst ? greedy(known[0]) : known.map(greedy).reduce((p, q) => (total(q) > total(p) ? q : p))
    let bestT = total(best)
    for (let it = 0, improved = true; improved && it < 200; it++) {
      improved = false
      for (let i = keepFirst ? 1 : 0; i < best.length; i++) {
        for (let j = i + 1; j < best.length; j++) {
          const c = [...best];
          [c[i], c[j]] = [c[j], c[i]]
          const t = total(c)
          if (t > bestT + 1e-9) { best = c; bestT = t; improved = true }
        }
      }
    }
    return [...best, ...unknown]
  }

  const api = { camelotCompatible, choosePlan, pairScore, orderBlock }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.MixPlan = api
})(typeof self !== 'undefined' ? self : this)
