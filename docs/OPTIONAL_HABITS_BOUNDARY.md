# Hábitos como módulo opcional

Hábitos se distribuye en su propio paquete oficial, igual que Metas. La compilación de desarrollo (`npm run build`) lo conserva integrado.

| Parte de la app | Sin Hábitos |
|---|---|
| Vista General | No muestra la tarjeta ni la lista de hábitos; la agenda ocupa todo el ancho. |
| Calendario | No carga hábitos. Los ejercicios con horario siguen apareciendo. |
| Metas | Oculta los hábitos vinculados. Al guardar una submeta conserva `habit_links` tal como estaba, porque no puede comprobar si esos hábitos existen. Completar una submeta no marca hábitos. |
| Ejercicio | Funciona completo, incluidos los horarios. |

Los datos están en `.notevault/habits`. Desinstalar los conserva, salvo que la persona elija moverlos a la papelera de la bóveda. Los hábitos de fábrica sin cambios ni registros no cuentan como datos de la persona, así que no hacen que la app ofrezca el módulo. Por eso `src/core/habitDefaults.ts` está fuera del motor.

## Horarios de los ejercicios

Antes se guardaban en el hábito `gym` (`exercise_schedules`). Ahora son de Ejercicio y están en `.notevault/ejercicio/horarios.json` (`src/core/exerciseSchedules.ts`):

- Mientras ese archivo no exista, se leen los del hábito `gym`. El primer cambio copia todos al archivo nuevo.
- Si se quita Hábitos junto con sus datos, los horarios se copian antes de moverlos a la papelera.
- El valor antiguo se conserva en `habits_config.json`, pero deja de usarse. Una versión anterior de la app no ve los cambios hechos después. Si se mueven a la papelera los datos de Ejercicio y luego se vuelve a crear el mismo ejercicio, reaparece esa hora antigua hasta que se cambie.

`habitsBoundary.test.ts` y `habits-delivery.spec.ts` comprueban la app con y sin el módulo.
