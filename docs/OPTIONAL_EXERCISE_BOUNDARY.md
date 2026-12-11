# Ejercicio como módulo opcional

Estado: la compilación de distribución genera un instalador base y un paquete oficial de Ejercicio separado. El catálogo público requiere publicar juntos los artefactos de cada release. `npm run build` sigue generando la variante de desarrollo con Ejercicio incluido.

## Qué se verificó

El paquete Windows de QA guardaba los mismos 906 PNG en `dist/workout-guide-assets` y en `node_modules/@bryllim/workout-guide/assets`. Se extrajeron ambos árboles de una copia del ASAR, se cotejaron y se creó un archivo base que ya no contiene ninguna de las dos copias. Los recursos se empaquetaron externamente con un inventario SHA-256. `node --test frontend/tools/exercise-assets-pilot.test.mjs` comprueba la separación y el rechazo de una imagen modificada. El inventario de este experimento no autentica un catálogo público; para publicar, fijar el digest del artefacto en metadatos oficiales.

Se ejecutaron `note-lifecycle.spec.ts` y `vault-migration.spec.ts` en Electron en Linux con el renderer resultante, sin el directorio de imágenes. Pasaron las seis pruebas. El ASAR modificado no es un instalador firmado ni se debe copiar sobre la aplicación instalada.

## Desacoplamiento de Calendario

`ScheduleManager` ya no construye su propio `ExerciseManager`. Si no se le proporciona la integración, Calendario muestra tareas y eventos sin agregar entrenamientos ni escribir su historial. La prueba usa una bóveda temporal con un entrenamiento completado, comprueba que el registro no cambia y comprueba que vuelve a verse al conectar Ejercicio. La aplicación que se distribuye actualmente todavía proporciona esa integración, por lo que su comportamiento no cambia.

## Distribución y verificación

Vista General, la barra lateral (expandida y compacta), la paleta de comandos y Calendario admiten que no haya integración de Ejercicio. La distribución base no registra sus operaciones ni contiene su interfaz, el motor o las imágenes. Se conservan los contratos que usa el núcleo, incluidos los enlaces y el resumen opcional en Vista General. Los ejercicios académicos de `core/practice/` no forman parte de este módulo.

Desde `frontend`, `npm run electron:build -- <directorio-nuevo> --win nsis` genera el instalador en `release/` y el archivo `.nvmodule` en `modules/`, ambos dentro del directorio indicado. Para Linux se puede usar `--linux AppImage`. `npm run build:delivery -- <directorio-nuevo>` compila la misma app sin ejecutar el empaquetador. `node tools/verify-exercise-installer.mjs <app.asar> <modules>` comprueba que los archivos del paquete están fuera del ASAR y que el paquete coincide con el catálogo dentro de él.

El catálogo del instalador fija la versión del release, el nombre del archivo, el tamaño y el SHA-256. Solo se ejecuta el código oficial del paquete que coincide exactamente con ese catálogo; no es un sistema de plugins de terceros. Los recursos verificados se sirven en sus mismas rutas locales, sin ampliar el CSP. El paquete se guarda fuera de la bóveda; al desinstalar se quita el paquete y se retiran sus operaciones, pero no se tocan rutinas, historial ni notas. Usa siempre el `.nvmodule` que acompaña a ese instalador, incluso si otro build dice mostrar la misma versión de la app.

`exercise-delivery.spec.ts` verifica la creación de una nota sin el módulo, el rechazo de un paquete modificado, la importación, las imágenes sin conexión, la desinstalación y la restauración del historial al reinstalar y reiniciar. La descarga se prueba contra respuestas controladas que incluyen los bytes del paquete real; eso no demuestra que el asset esté publicado. La validación manual en Windows y la descarga desde el release público se comprueban por separado.
