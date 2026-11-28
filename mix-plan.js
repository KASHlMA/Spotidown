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

  const api = { camelotCompatible }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.MixPlan = api
})(typeof self !== 'undefined' ? self : this)
