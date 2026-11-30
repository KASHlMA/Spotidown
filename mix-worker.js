// Análisis para las mezclas en un hilo aparte (Web Worker): medir ritmo, tono y dónde cantan tarda
// varios segundos por canción y, hecho en la página, congelaba la interfaz (el DJ y sus bloques se
// sentían trabados). Aquí sólo llegan las muestras ya decodificadas (decodificar necesita la página).
importScripts('mix-analysis.js', 'mel.js', 'vox.js')

const mono = chans => {
  const x = new Float32Array(chans[0].length)
  for (const d of chans) for (let i = 0; i < x.length; i++) x[i] += d[i] / chans.length
  return x
}

self.onmessage = async ({ data }) => {
  const { id, kind, chans, sr } = data
  try {
    if (kind === 'rhythm') {
      const x = mono(chans)
      self.postMessage({ id, ok: { rhythm: MixAnalysis.analyzeRhythm(x, sr), key: { camelot: MixAnalysis.detectKey(x, sr).camelot } } })
    } else if (kind === 'voice') {
      await Vox.load()
      const y = mono(chans), dur = y.length / sr
      const ranges = dur > 130 ? [{ from: 0, to: 60 }, { from: dur - 60, to: dur }] : [{ from: 0, to: dur }]
      self.postMessage({ id, ok: await Vox.timeline(y, ranges) })
    }
  } catch (e) {
    self.postMessage({ id, err: e.message || String(e), voxBroken: kind === 'voice' && /no cargó|load|fetch/i.test(String(e.message)) })
  }
}
