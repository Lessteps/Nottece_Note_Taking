# Créditos

## Biblioteca de ejercicios (módulo Ejercicio)

- Ejercicio ilustrado: [`@bryllim/workout-guide`](https://github.com/bryllim/workout-guide)
  (302 ejercicios, código MIT).
- Ilustraciones: Bryl Lim, bajo
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/),
  con poses base de [Everkinetic](https://github.com/everkinetic/data)
  (CC BY-SA 4.0). Ver `ATTRIBUTION.md` del paquete en
  `frontend/node_modules/@bryllim/workout-guide/ATTRIBUTION.md`.
- Uso en NoteVault: solo metadatos + búsqueda local (offline) en
  `frontend/src/lib/exerciseLibrary.ts` y vista
  `frontend/src/components/exercise/Library.tsx`. Sin redistribución de
  medios.

## Instrucciones de los ejercicios

Las instrucciones paso a paso (`frontend/src/lib/exerciseInstructions.*.json`)
son **redacción propia de NoteVault**: 302 ejercicios, 1797 pasos, escritos
para este proyecto. No proceden de ningún dataset de terceros.

Revisión: son correctas en técnica general, pero no están revisadas por un
profesional de la salud. Si vas a entrenar peso fuerte con un ejercicio nuevo,
comprueba la técnica con alguien cualificado antes de subir carga.

## Dictado por voz (complemento)

No viene con la app: se descarga de sus autores al instalar el complemento.

- Modelos de voz, convertidos a ONNX y cuantizados a int8 por el proyecto sherpa-onnx:
  - [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) y
    [FastConformer Hybrid Large P&C, español](https://huggingface.co/nvidia/stt_es_fastconformer_hybrid_large_pc) de NVIDIA, bajo
    [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  - [Moonshine Base](https://huggingface.co/UsefulSensors/moonshine) de Useful Sensors (MIT).
- Motor: [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0) con
  [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).

## Otras dependencias

Las dependencias de producción usan licencias compatibles con GPL-3.0 (MIT, BSD, ISC, SIL OFL 1.1, MPL-2.0/Apache-2.0 para DOMPurify, PSF-2.0). Sus licencias se incluyen con cada paquete en `node_modules/`.
