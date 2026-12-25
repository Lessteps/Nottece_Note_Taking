# Notas como módulo opcional

Notas se distribuye en su propio paquete oficial y **viene instalado**, igual que Tareas (ver [paquetes incluidos en el instalador](OPTIONAL_TASKS_BOUNDARY.md#paquetes-incluidos-en-el-instalador)). El Calendario no es un módulo: siempre está.

Las notas son la bóveda, y otros módulos también las abren. Por eso el paquete lleva la sección, no los archivos.

| Se va con Notas | Se queda en la app |
|---|---|
| Explorador, etiquetas, marcadores y grafo | Ver y editar una nota o un canvas que abra otro módulo |
| Crear notas, carpetas y canvas a mano | Lo que otros módulos escriben en la bóveda |
| Nota diaria, plantillas y sus ajustes | «Buscar en Vault» (Ctrl+P), sin ofrecer crear |
| Lo que el chat busca y cambia en las notas | Enviar al chat la nota abierta o un archivo elegido |

- Sin Notas, «Ver carpeta» abre el explorador del sistema.
- El permiso «Notas» del chat deja de valer mientras el módulo no está, aunque la persona lo hubiera dado.
- Desinstalar no ofrece borrar datos: `dataFolders` no devuelve ninguna carpeta para `notas`.

## Dónde está cada parte

- `src/api/modules/notesSection.ts` y `src/api/skills/notes.ts`: van en el paquete, junto con `Explorer.tsx`.
- `src/api/modules/notes.ts`: leer, guardar, mover y buscar. Está en la app porque lo usan todos.
- `NotesModule.tsx`: la pantalla que muestra archivos. Está en la app y carga el explorador solo si el módulo está.

El paquete no lleva copias de los archivos de la app, igual que el de Mentor: con dos cachés de la bóveda, una quedaría vieja. `tools/module-host.mjs` calcula qué comparten.

`notesBoundary.test.ts`, `withoutNotes.test.tsx` y `notes-delivery.spec.ts` lo comprueban.
