# Plan: prerrequisitos y regeneración de la práctica del Mentor

## Alcance y estado

Plan del Mentor: `2026-10-06_2027-04-05`, Full Stack Junior · Entrevistas técnicas. Para no excluir Python ni otros lenguajes contenidos en áreas más grandes, se toman los primeros 10 temas **de cada grupo y subárea** del plan, en el orden mostrado por Mentor. Los temas comunes se trabajan una sola vez. El inventario `primeros-diez-mentor.json` registra los 41 grupos, 360 temas distintos y el estado de cada uno; 47 no tenían carpeta al iniciar. Todos figuran pendientes hasta que existan pruebas, no solo porque se haya abierto o generado un archivo.

Este inventario corresponde al plan de programación: no acredita la revisión de los otros planes de inglés, marketing o matemáticas. Los nombres, las rutas y el avance existente no deben cambiarse por conveniencia.

## Diagnóstico inicial de Python

El índice `2.1 Python/00 Units — 2.1 Python.md` omitía los temas `2.1.0` y `2.1.0.1` y presentaba módulos antes de variables. El Mentor sí comienza por introducción, entrada/salida y variables; su ruta separa los detalles de estructura de proyectos para más adelante. Se añadieron al índice los dos temas iniciales y se aclaró que es un catálogo, mientras que el orden de estudio lo establece Mentor. No se debe concluir que toda la ruta de Python esté validada: hay que revisar dependencias, ejemplos y ejercicios de cada tema.

## Procedimiento obligatorio para cada tema

1. Leer la teoría, los prerrequisitos reales, el orden del Mentor, la matriz de práctica y TODOS los ejercicios del tema. Registrar funciones, notación y conceptos que cada ejercicio exige y dónde se enseñan. La mera mención o el número anterior no prueba enseñanza ni dominio.
2. Revisar el orden de la ruta. Toda operación necesaria debe explicarse antes de exigirse; si falta, reparar la teoría o posponer el ejercicio. Si una dependencia requiere cambiar el plan, usar el protocolo `tools/ai-plan.mjs` con simulación, respaldo y `verify`, conservando todos los temas y avances.
3. Regenerar teoría, plan de práctica y ejercicios para el alcance solicitado solo con contenido explícitamente enseñado, ejemplos trabajados y rúbricas verificables. Los ejemplos no deben responder literalmente el ejercicio calificado. Comprobar ejecución y salida cuando sea posible.
4. Proteger la continuidad: respaldar cada archivo antes de cambiarlo, conservar identificadores y rutas que conectan intentos y borradores, y no borrar ni archivar resultados del usuario. No sustituir un ejercicio con intentos por uno distinto usando el mismo identificador; conservar su relación histórica explícita.
5. Validar estructura, cobertura, secuencia, pistas, solución, rúbrica y casos ejecutables. El buscador de llamadas es un filtro de candidatos, no una prueba de comprensión ni una garantía contra conceptos omitidos. Registrar evidencia y discrepancias concretas en el inventario.
6. Actualizar mapas e índices de la aplicación mediante las herramientas existentes, invalidar cachés y comprobar en Mentor que el tema y los ejercicios nuevos se muestran con el progreso anterior. Si algo falla, restaurar ese lote desde su copia; no marcarlo terminado.

## Criterios de cierre

- Cada uno de los 360 temas tiene estado validado o una incidencia explícita sin presentar como completado, incluida la creación de los que faltaban.
- Cada práctica exige únicamente conceptos enseñados y referenciados; la dificultad no introduce capacidades nuevas sin explicación.
- Las skills, el generador y la validación se mantienen coherentes. La falta de teoría impide generar a ciegas; cualquier control automático declara sus límites.
- `node tools/ai-plan.mjs verify --plan 2026-10-06_2027-04-05` sigue en `ok: true`; el índice maestro y las rutas de Mentor coinciden con los cambios de temario.
- Se prueban la visualización y navegación reales en Mentor, los ejercicios y la conservación de intentos, no solo la existencia de archivos.

## Registro inicial

- 2026-12-12: inventario generado desde el plan real; 7 áreas, 41 grupos, 360 temas únicos, 47 sin carpeta.
- Verificación inicial de Mentor: `ok: true`, con dos advertencias de inversión de semana en Frontend y Tooling and Quality que ya existían.
- `input()` se explicó en el primer tema de Python y se habilitó la entrada de varias líneas en el ejecutor; quedan por revisar y regenerar el resto de sus ejercicios.
- Las skills y el prompt ahora requieren enseñanza previa; se bloquea la generación de programación sin teoría, sin afirmar que eso valida su calidad.
- 2026-12-12: tres ejercicios adicionales del tema `2.1.0` que usan `input()` señalan la teoría previa; sus archivos originales se copiaron a `.trash/regenerar/revision-prerrequisitos-20261212-173456`. El cuarto ya tenía esa indicación. No se modificaron las soluciones ni los resultados guardados.
- La nota `2.1.0` volvió a cumplir el límite de formato (`check_format`: 1 tema, 0 fallos); la copia previa está en `.trash/regenerar/teoria-prerrequisitos-20261212-173526`. La regeneración y revisión pedagógica completa del tema siguen pendientes.
- Riesgo detectado en la regeneración existente: el flujo archiva `ej_*.md` y crea nombres nuevos, mientras que el historial se asocia al `id` o nombre original. No ejecutarlo en bloque hasta verificar y preservar explícitamente las conexiones de progreso e historial en las vistas de Mentor.
- Inventario de los 360 temas: 1.917 ejercicios existentes, 232 temas sin ejercicios y 71 sin nota de teoría (47 de estos sin carpeta). Dos ejercicios tienen intentos o borrador detectables. Estas cifras son una fotografía local y deben recalcularse antes de cada lote.
- Protección añadida al flujo de regeneración por la app y por agente: conserva el archivo original cuando hay intentos, borrador, solicitud de corrección pendiente o un historial que no se puede verificar. El flujo con agente vuelve a comprobarlo al aplicar el lote, por si apareció trabajo después de preparar la tarea. Pruebas: 60 casos de los flujos y protección aprobados. La protección no reemplaza la verificación de contenido y Mentor por tema ni implica que los ejercicios conservados ya estén actualizados.
- Dependencia adicional confirmada: `2.1.2.4 Type conversion and NoneType` utiliza `if ... is not None` en la teoría y en ejercicios, pero `2.1.5.1 Conditional branching with if, elif and else` aparece más adelante en la ruta del Mentor. Hay que enseñar una condición mínima antes de exigirla o reordenar el tema y sus dependencias; la presencia textual de `if` en ejemplos no demuestra enseñanza. No se ha elegido ni aplicado todavía una reordenación global.
- `2.1.2.3 Booleans and truthiness` también usa listas y comparaciones antes de sus temas detallados; verificar enseñanza previa y adaptar la ruta o los ejemplos. El orden de rutas anterior por sí solo no acredita que el alumno conozca esos conceptos.
- `2.1.2.3`: introducción a comparaciones `==`, `!=` y listas vacías/no vacías añadida antes de la práctica; ocho enunciados apuntan a ella sin modificar pistas, soluciones ni rúbricas. Respaldos en `.trash/regenerar/prerrequisitos-booleanos-20261212-174244` y `.trash/regenerar/prerrequisitos-booleanos-ejercicios-20261212-174310`. El formato pasa; se ejecutaron y compararon manualmente tres ejemplos. Regeneración y visualización en Mentor siguen pendientes.
- El verificador de ejemplos no detectaba bloques en notas CRLF y devolvía éxito incluso si `py -3` fallaba. Ahora normaliza CRLF, busca una instalación de Python disponible y falla si un proceso termina con error; hay dos pruebas del CLI. La comparación semántica de la salida todavía es manual: una salida exitosa no demuestra corrección.
