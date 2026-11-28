# Modelos de audio

Modelos de [Essentia](https://essentia.upf.edu/models.html) (Music Technology Group, Universitat Pompeu Fabra), en formato ONNX:

- `discogs-effnet-bsdynamic-1` — 400 estilos musicales de Discogs + embedding de 1280 dimensiones (huella para la radio).
- `mtg_jamendo_moodtheme-discogs-effnet-1` — 56 moods/temas a partir del embedding anterior.

Licencia: [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — uso no comercial, con atribución.
- `voice_instrumental-discogs-effnet-1` — si hay voz o es instrumental (cada ~2 s), a partir del embedding de Discogs-EffNet. Lo usa la app (vox.js, con onnxruntime-web) para no encimar voces al mezclar canciones.
