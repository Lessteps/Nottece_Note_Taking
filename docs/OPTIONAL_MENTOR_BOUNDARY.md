# Mentor como módulo opcional

Mentor se distribuye en su propio paquete oficial, igual que Hábitos. La compilación de desarrollo (`npm run build`) lo conserva integrado.

El estudio es de la app: notas, temas, ejercicios, repasos, exámenes, práctica de programación y banco del gimnasio de habilidades. Mentor añade los planes, la agenda, la conversación, los temas atómicos y el pomodoro, que guarda sus minutos en un plan.

| Parte de la app | Sin Mentor |
|---|---|
| Barra superior y tira derecha | No muestran el pomodoro ni el botón de Mentor. Al desinstalar, el reloj se pausa. |
| Notas y temas | No muestran la ruta del plan. Renombrar o mover una carpeta sigue actualizando los planes guardados (`planPathSync.ts`). |
| Calendario | No carga los bloques del plan. Un evento propio de estudio se abre como cualquier otro. |
| Metas | Oculta «Vincular plan Mentor» y «Conectar fase Mentor». Las metas ya creadas siguen igual. |
| Generación de temas | Funciona completa, sin ofrecer añadirlos a un plan. |
| Katas | Se abren como ejercicios normales: no se comprueban los requisitos del plan, porque no habría dónde cumplirlos. |
| Ajustes | Oculta «Revisión de rutas». |

Los datos están en `.notevault/mentor`. Desinstalar los conserva, salvo que la persona elija moverlos a la papelera de la bóveda. `topic_id_index.json` lo escribe la app por su cuenta, así que no cuenta como dato de la persona.

## Al desinstalar

Lo que esté en marcha se detiene antes de tocar los datos (`_shutdown_mentor*` y `_shutdown_atomic`): se cancelan las llamadas a la IA y la ejecución de un plan queda en pausa, para continuarla al reinstalar. `setRuntimeMentor` espera a que terminen, hasta 3 segundos.

## Archivos compartidos con la app

Mentor usa muchos archivos que también usa la app. Con una copia en el paquete habría dos cachés, dos bloqueos de generación y dos clases `ApiError`. Por eso el paquete no lleva copias: `tools/module-host.mjs` calcula qué archivos comparte, la app los publica al arrancar y el paquete los toma de ahí.

- Se calcula en cada compilación. No hay una lista que mantener.
- El paquete solo funciona con la compilación de la app con la que se creó. Ya era así: el catálogo lo fija por SHA-256.
- El paquete lee cada valor una vez, al cargarse. Si importa un `export let` de la app, la compilación falla.

El motor SQL de los ejercicios (PGlite, 16 MB) solo lo usa Mentor y viaja en su paquete. `skill_gym_pglite_assets` lo lee de `src/api/moduleAssets.ts`, donde están los archivos de los módulos instalados.

`mentorBoundary.test.ts`, `withoutMentor.test.tsx` y `mentor-delivery.spec.ts` comprueban la app con y sin el módulo.
