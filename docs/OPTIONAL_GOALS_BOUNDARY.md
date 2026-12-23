# Metas como módulo opcional

Metas se distribuye en su propio paquete oficial, igual que Proyectos. La compilación de desarrollo (`npm run build`) lo conserva integrado.

| Parte de la app | Sin Metas |
|---|---|
| Vista General | No muestra las metas. La sección desaparece si tampoco está Proyectos. |
| Calendario | No carga vencimientos de metas. «Auto-planificar metas» reparte los bloques del plan activo de Mentor. |
| Mentor | Conserva los planes y sus enlaces a metas, pero no lee ni crea metas: avisa que hay que instalar el módulo. |

Las áreas de vida (`.notevault/areas`) y los hábitos siguen en la app: Proyectos y otros módulos también los usan.

Los datos están en `.notevault/metas`. Desinstalar los conserva, salvo que la persona elija moverlos a la papelera de la bóveda. Quien viene de la 0.1.0 con metas recibe la oferta de instalar el módulo al abrir la app.

Los estados y filtros que usan Vista General y Mentor están en `src/core/goalConstants.ts`, para que el motor (`goalManager.ts`) viaje solo en el paquete. `goalsBoundary.test.ts` y `goals-delivery.spec.ts` comprueban la app con y sin el módulo.
