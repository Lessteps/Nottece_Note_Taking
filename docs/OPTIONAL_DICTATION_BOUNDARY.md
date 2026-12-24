# Dictado por voz como complemento

Se instala desde «Tienda → Complementos → Dictado por voz», también en el build de desarrollo. No es un paquete `.nvmodule`: el motor y los modelos de voz pesan entre 145 y 685 MB y se descargan de sus autores (npm y Hugging Face). Cada archivo tiene fijados su tamaño y su SHA-256 en `frontend/src/api/dictationStore.ts`; si algo no coincide, no se instala. Si la conexión se corta, reintentar continúa donde quedó mientras la app siga abierta.

El botón (`VoiceButton`) solo existe en los chats cuando `app_info` responde `dictation_available: true`. Escribe el texto en el cuadro y nunca lo envía.

El motor es código nativo y corre en un proceso aparte (`frontend/electron/dictationWorker.ts`), que se cierra tras tres minutos sin uso. Antes de abrirlo se comprueba otra vez el SHA-256 de sus archivos. El audio va por memoria: no se escribe en disco ni sale del equipo.

Los archivos están en `~/.notevault/dictation`: `engine/<versión>` y una carpeta por modelo, `<modelo>/<versión>`. Se borran al desinstalar. No guarda nada en la bóveda.

Hay motor para Windows x64 y Linux x64. Al cambiar sus archivos hay que actualizar los hashes y `ENGINE_VERSION`; con los de un modelo, `VOICE_VERSION`.

## Modelos de voz

La ficha del complemento permite descargar varios, elegir cuál escucha y eliminar los demás. «Instalar» trae el recomendado. El motor se descarga una sola vez y se usa un modelo cada vez; la elección se guarda en los ajustes de la app (`dictation_voice`). Los nombres y las descripciones están en `frontend/src/lib/dictationVoices.ts`.

Medidos con grabaciones de FLEURS (conjunto `dev`, entre 40 y 100 frases por idioma) en un AMD Athlon Gold 3150U con 2 hilos:

| Modelo | Idiomas | Palabras equivocadas | Velocidad | Memoria | Descarga |
|---|---|---|---|---|---|
| Parakeet TDT 0.6B v3 (Preciso) | Español e inglés | 3,6 % es · 5,6 % en | 2,7 veces el audio | 1,5 GB | 672 MB |
| FastConformer es (Ligero en español) | Español | 8,1 % | 14,6 veces | 530 MB | 132 MB |
| Moonshine Base (Ligero en inglés) | Inglés | 10,8 % | 8,9 veces | 610 MB | 287 MB |

Descartados: Whisper base (12 % es, 14 % en) y Whisper small (6,5 % es y 6,3 % en, pero tarda lo mismo que dura el audio), porque además inventan texto cuando hay silencio; FastConformer multilingüe, porque su licencia no es clara.

Para ofrecer otro: una licencia abierta, medirlo así y probarlo en la app con voz real antes de agregarlo.

## Probarlo con voz real

`frontend/e2e/dictation.spec.ts` explica las variables `NV_DICTATION_VOICES` y `NV_DICTATION_FILES`. CI no ejecuta esa parte por el tamaño de la descarga.
