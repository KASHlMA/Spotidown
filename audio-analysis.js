// Análisis de audio local con los modelos de Essentia (Discogs-EffNet) en ONNX.
// Reproduce el preprocesado de TensorflowInputMusiCNN de Essentia:
// 16 kHz mono, frames de 512 / hop 256, ventana Hann, espectro de potencia,
// 96 bandas mel (Slaney, normalización unit_tri) y log10(1 + 10000·x).
const { spawn } = require('child_process')
const fs   = require('fs')
const path = require('path')
const ort  = require('onnxruntime-node')

const { SR, HOP, BANDS, PATCH, PATCH_HOP, melFrames } = require('./mel')
const MAX_PATCHES = 40       // suficiente para describir la canción sin analizarla entera

const MODELS = path.join(__dirname, 'models')
const EFFNET = 'discogs-effnet-bsdynamic-1'
const MOOD   = 'mtg_jamendo_moodtheme-discogs-effnet-1'

function findFfmpeg() {
  for (const p of [path.join(__dirname, '..', 'ffmpeg.exe'), path.join(__dirname, 'ffmpeg.exe')])
    if (fs.existsSync(p)) return p
  return 'ffmpeg'
}
const FFMPEG = findFfmpeg()

// MP3 → Float32Array mono a 16 kHz
function decode(file) {
  return new Promise((resolve, reject) => {
    const ff = spawn(FFMPEG, ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', 'pipe:1'],
      { windowsHide: true })
    const chunks = []
    let err = ''
    ff.stdout.on('data', c => chunks.push(c))
    ff.stderr.on('data', c => { err += c })
    ff.on('error', reject)
    ff.on('close', code => {
      const buf = Buffer.concat(chunks)
      if (!buf.length) return reject(new Error(err.trim() || `ffmpeg salió con código ${code}`))
      resolve(new Float32Array(buf.buffer, buf.byteOffset, buf.length >> 2))
    })
  })
}

let sessions = null
async function loadModels() {
  if (sessions) return sessions
  // Pocos hilos: corre en segundo plano mientras suena música
  const opts = { intraOpNumThreads: Math.max(1, Math.min(3, require('os').cpus().length - 2)) }
  const [effnet, mood] = await Promise.all([
    ort.InferenceSession.create(path.join(MODELS, EFFNET + '.onnx'), opts),
    ort.InferenceSession.create(path.join(MODELS, MOOD + '.onnx'), opts),
  ])
  const meta = name => JSON.parse(fs.readFileSync(path.join(MODELS, name + '.json'), 'utf8'))
  sessions = { effnet, mood, genreClasses: meta(EFFNET).classes, moodClasses: meta(MOOD).classes }
  return sessions
}

// Devuelve probabilidades medias de 400 estilos, 56 moods y el embedding (1280)
async function analyze(file) {
  const s = await loadModels()
  const pcm = await decode(file)
  const nFrames = Math.floor(pcm.length / HOP)
  const total = Math.max(1, Math.floor((nFrames - PATCH) / PATCH_HOP) + 1)
  // Se reparten los parches por la canción, saltando intro y final
  const lo = total > 10 ? Math.floor(total * 0.08) : 0
  const hi = total > 10 ? Math.ceil(total * 0.92) : total
  const n = Math.min(MAX_PATCHES, hi - lo)
  const input = new Float32Array(n * PATCH * BANDS)
  for (let p = 0; p < n; p++) {
    const idx = lo + Math.floor(p * (hi - lo) / n)
    melFrames(pcm, idx * PATCH_HOP, PATCH, input, p * PATCH * BANDS)
  }

  const eff = s.effnet
  const res = await eff.run({ [eff.inputNames[0]]: new ort.Tensor('float32', input, [n, PATCH, BANDS]) })
  const [predName, embName] = eff.outputNames
  const mean = (t, dim) => {
    const out = new Float32Array(dim)
    for (let p = 0; p < n; p++) for (let i = 0; i < dim; i++) out[i] += t.data[p * dim + i] / n
    return out
  }
  const genres = mean(res[predName], 400)
  const embeds = res[embName]

  // El modelo de mood recibe embeddings de 1 parche; se promedian las predicciones
  const md = s.mood
  const mres = await md.run({ [md.inputNames[0]]: new ort.Tensor('float32', embeds.data, [n, 1280]) })
  const moodOut = mres[md.outputNames.find(o => /Sigmoid/i.test(o)) || md.outputNames[0]]
  const moods = new Float32Array(56)
  for (let p = 0; p < n; p++) for (let i = 0; i < 56; i++) moods[i] += moodOut.data[p * 56 + i] / n

  return { genres, moods, emb: mean(embeds, 1280), duration: pcm.length / SR }
}

module.exports = { analyze, loadModels }
