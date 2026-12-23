# Proyectos como módulo opcional

La distribución separa Proyectos, Ejercicio, Finanzas y Alimentación en paquetes oficiales independientes. Usa «Tienda → Proyectos → Importar archivo oficial» con el `.nvmodule` que acompaña al instalador. La compilación de desarrollo (`npm run build`) conserva los módulos integrados.

Si falta Proyectos, Vista General conserva las metas y las tareas y no muestra las tarjetas ni los accesos al tablero. Calendario no carga los vencimientos de proyectos o incidencias, y no puede marcar acciones de un recordatorio obsoleto. Mentor conserva los planes, entregables y proyectos de práctica; solo depende del paquete para consultar o crear tableros en el módulo Proyectos. Los vínculos existentes se conservan en el plan.

El paquete vive fuera de la bóveda. Desinstalar elimina sus recursos y operaciones, pero conserva los archivos de proyectos, incidencias y notas, salvo que la persona elija moverlos a la papelera de la bóveda. Las carpetas vinculadas nunca se tocan. `projects-delivery.spec.ts` comprueba la conservación byte por byte de un proyecto y su incidencia, y verifica que el vencimiento reaparece sin reiniciar. `combined-module-lifecycle.spec.ts` comprueba dos ciclos de reinstalación en distinto orden para cada uno de los cuatro módulos, dejando los demás activos.

El instalador y el paquete correspondiente deben publicarse juntos para habilitar la descarga pública. Mientras tanto, la importación por archivo funciona sin red.
