# Tareas como módulo opcional

Tareas se distribuye en su propio paquete oficial, igual que Hábitos, con una diferencia: **viene instalado**. La compilación de desarrollo (`npm run build`) lo conserva integrado.

| Parte de la app | Sin Tareas |
|---|---|
| Vista General | No muestra la tarjeta ni la lista de tareas. |
| Calendario | Funciona completo con sus eventos y rutinas. No carga tareas ni ofrece crearlas. |
| Mentor | Su informe no cuenta tareas y las correcciones no ofrecen «Crear tarea». Las que ya se convirtieron lo siguen indicando. |
| Chat | No ofrece acciones de tareas. |
| Recordatorios | No se consultan. |

Los datos están en `.notevault/tareas`. Desinstalar los conserva, salvo que la persona elija moverlos a la papelera de la bóveda.

`src/core/taskConstants.ts` tiene lo que el resto de la app comparte con las tareas (estados y lectura de fechas) y por eso está fuera del motor.

## Paquetes incluidos en el instalador

Los módulos marcados con `included` en `src/lib/moduleCatalog.ts` llevan su paquete dentro de la app, en `dist-electron/included`:

- La primera vez se instala solo. Si la persona lo desinstala, queda anotado en `~/.notevault/module-suggestions.json` y no vuelve hasta que lo pida.
- Al actualizar la app, el paquete anterior se cambia por el nuevo al abrir, sin descargar nada. Un paquete dañado se repara igual.
- Reinstalarlo desde la Tienda no necesita conexión.
- La pregunta de bienvenida no lo ofrece, porque ya está.

`tasksBoundary.test.ts`, `optionalModulePackages.test.ts` y `tasks-delivery.spec.ts` lo comprueban.
