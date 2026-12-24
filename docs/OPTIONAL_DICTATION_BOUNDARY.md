# Dictado por voz como complemento

Se instala desde «Tienda → Complementos → Dictado por voz», también en el build de desarrollo. No es un paquete `.nvmodule`: el motor y el modelo de voz pesan 670 MB y se descargan de sus autores (npm y Hugging Face). Cada archivo tiene fijados su tamaño y su SHA-256 en `frontend/src/api/dictationStore.ts`; si algo no coincide, no se instala. Si la conexión se corta, reintentar continúa donde quedó mientras la app siga abierta.

El botón (`VoiceButton`) solo existe en los chats cuando `app_info` responde `dictation_available: true`. Escribe el texto en el cuadro y nunca lo envía.

El motor es código nativo y corre en un proceso aparte (`frontend/electron/dictationWorker.ts`), que se cierra tras tres minutos sin uso. Antes de abrirlo se comprueba otra vez el SHA-256 de sus archivos. El audio va por memoria: no se escribe en disco ni sale del equipo.

Los archivos están en `~/.notevault/dictation/<versión>` y se borran al desinstalar. No guarda nada en la bóveda.

Hay motor para Windows x64 y Linux x64. Para cambiar el motor o el modelo hay que actualizar los hashes y `DICTATION_VERSION`.

## Probarlo con voz real

`frontend/e2e/dictation.spec.ts` explica las variables `NV_DICTATION_VOICES` y `NV_DICTATION_FILES`. CI no ejecuta esa parte por el tamaño de la descarga.
