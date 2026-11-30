// Dónde cantan en una canción, para no encimar dos voces al mezclar. Usa los modelos de Essentia
// (Discogs-EffNet → voice_instrumental) con onnxruntime-web, dentro de la app. Sólo se analizan los
// tramos que importan para mezclar (el primer y el último minuto).
// Global Vox en el navegador; en Node sólo voiceSpan (para las pruebas).
;(function (root) {
  const ORT_DIR = 'node_modules/onnxruntime-web/dist/'
  const EFFNET = 'models/discogs-effnet-bsdynamic-1.onnx'
  const VOICE = 'models/voice_instrumental-discogs-effnet-1.onnx'
  let sessions = null

  function loadScript(src) {
    // dentro de un Worker (mix-worker.js) no hay página: se carga directo
    if (typeof document === 'undefined') { try { importScripts(src); return Promise.resolve() } catch (e) { return Promise.reject(new Error('no cargó ' + src)) } }
    return new Promise((ok, bad) => {
      const s = document.createElement('script')
      s.src = src; s.onload = ok; s.onerror = () => bad(new Error('no cargó ' + src))
      document.head.appendChild(s)
    })
  }

  // Carga onnxruntime-web y los dos modelos (la primera vez; ~33 MB entre todo)
  function load(base = '') {
    if (sessions) return sessions
    sessions = (async () => {
      if (!root.ort) await loadScript(base + ORT_DIR + 'ort.wasm.min.js')
      const ort = root.ort
      ort.env.wasm.numThreads = 1          // un hilo: no le quita fuerza a la música ni a la interfaz
      // dirección completa: con una ruta suelta ('node_modules/…') el import la toma como nombre de paquete
      ort.env.wasm.wasmPaths = new URL(base + ORT_DIR, location.href).href
      const [effnet, voice] = await Promise.all([EFFNET, VOICE].map(m => ort.InferenceSession.create(base + m, { executionProviders: ['wasm'] })))
      return { ort, effnet, voice }
    })()
    sessions.catch(() => { sessions = null })
    return sessions
  }

  // Probabilidad de voz por parche (~2 s, uno cada ~1 s) en cada tramo { from, to } (segundos).
  // pcm: mono a 16 kHz. Centro de cada parche: from + off + i·hop
  async function timeline(pcm, ranges, base = '') {
    const { ort, effnet, voice } = await load(base)
    const M = root.Mel
    const hop = M.PATCH_HOP * M.HOP / M.SR, off = M.PATCH * M.HOP / M.SR / 2
    const parts = []
    for (const r of ranges) {
      const f0 = Math.max(0, Math.floor(r.from * M.SR / M.HOP))
      const fEnd = Math.floor(Math.min(r.to, pcm.length / M.SR) * M.SR / M.HOP)
      const n = Math.max(0, Math.floor((fEnd - f0 - M.PATCH) / M.PATCH_HOP) + 1)
      const probs = []
      for (let b = 0; b < n; b += 32) {
        const m = Math.min(32, n - b), input = new Float32Array(m * M.PATCH * M.BANDS)
        for (let p = 0; p < m; p++) M.melFrames(pcm, f0 + (b + p) * M.PATCH_HOP, M.PATCH, input, p * M.PATCH * M.BANDS)
        const e = await effnet.run({ [effnet.inputNames[0]]: new ort.Tensor('float32', input, [m, M.PATCH, M.BANDS]) })
        const emb = e[effnet.outputNames[1]]
        const v = await voice.run({ [voice.inputNames[0]]: new ort.Tensor('float32', emb.data, [m, 1280]) })
        const out = v[voice.outputNames.find(o => /Softmax/i.test(o)) || voice.outputNames[0]].data
        for (let p = 0; p < m; p++) probs.push(+out[p * 2 + 1].toFixed(2))   // [instrumental, voz]
        await new Promise(r2 => setTimeout(r2, 0))   // deja respirar a la interfaz entre lotes
      }
      parts.push({ from: f0 * M.HOP / M.SR, to: r.to, voice: probs })
    }
    return { hop, off, parts }
  }

  // Preguntas sobre la línea de voz. Fuera de lo analizado se supone que cantan (conservador: así
  // nunca se enciman voces por falta de datos)
  function voiceSpan(tl, thr = 0.5) {
    const partAt = t => tl.parts.find(p => t >= p.from && t <= p.to)
    const ctr = (p, i) => p.from + tl.off + i * tl.hop
    return {
      // hasta cuándo cantan antes de t (fin del último parche con voz)
      lastVoiceBefore(t) {
        const p = partAt(t)
        if (!p) return t
        for (let i = p.voice.length - 1; i >= 0; i--) if (p.voice[i] > thr && ctr(p, i) <= t) return Math.min(t, ctr(p, i) + 1)
        return p.from
      },
      // desde cuándo cantan después de t (inicio del primer parche con voz)
      firstVoiceAfter(t) {
        const p = partAt(t)
        if (!p) return t
        for (let i = 0; i < p.voice.length; i++) if (p.voice[i] > thr && ctr(p, i) >= t) return Math.max(t, ctr(p, i) - 1)
        return p.to
      },
    }
  }

  const api = { load, timeline, voiceSpan }
  if (typeof module !== 'undefined' && module.exports) module.exports = { voiceSpan }
  else root.Vox = api
})(typeof self !== 'undefined' ? self : this)
