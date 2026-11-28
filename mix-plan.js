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

  const api = { camelotCompatible, choosePlan }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.MixPlan = api
})(typeof self !== 'undefined' ? self : this)
