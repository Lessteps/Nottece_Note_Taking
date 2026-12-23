# Cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Las versiones siguen [SemVer](https://semver.org/lang/es/).

## [Sin publicar]

### Añadido
- Mentor: un **temario general** siempre al día para IAs y personas — `00 Master syllabus.md` y su gemelo JSON en cada espacio de estudio. Un solo archivo con cada ruta (plan) → área → asignatura → tema → pieza, con número, tiempo, semana del plan y estado (teoría, mapa, práctica, ejercicios, hecho), más la biblioteca de temas que no están en ningún plan. La app lo reescribe cada vez que se sincroniza el plan (solo si cambió) y se puede regenerar con `mentor_master_syllabus`.
- Mentor: crear un plan con otra IA (Antigravity o un chat) sin clave de API ni modelo local. NoteVault escribe el pedido en la bóveda y valida la respuesta antes de crear el plan.
- **Tienda**, en la barra lateral: todos los módulos con su descripción, tamaño y estado, un buscador y filtros, y botones para instalarlos, abrirlos, actualizarlos o desinstalarlos. Las descargas muestran su progreso y se pueden cancelar. Cada módulo tiene una ficha con capturas, qué hace y qué datos guarda. Reemplaza al diálogo «Gestionar módulos».
- Bienvenida: la primera vez, una franja arriba pregunta qué módulos quieres usar. No bloquea la app y se puede omitir.
- Módulos: los que instalaste ahora se actualizan solos al actualizar la app. Sin conexión, la app abre igual, el módulo queda como «Actualización pendiente» con tus datos intactos y se reintenta solo.
- Módulos: si tu bóveda tiene datos de un módulo que no está instalado (por ejemplo, si vienes de la 0.1.0, que los traía todos), la app te ofrece instalarlo. «Ahora no» se recuerda.

### Corregido
- Legibilidad: el texto secundario, y los textos verdes, ámbar, rojos y azules del tema claro, ahora llegan al contraste 4,5:1 de WCAG AA en todas las pantallas.
- Diálogos: al abrir uno, el foco del teclado entra en él, Tab no se sale, Escape cierra solo el de encima y el foco vuelve a donde estaba.
- Diálogos: lo mismo vale ahora para los que tienen diseño propio (editor de eventos, rutinas, detalle de issue y de submeta, paleta de comandos, buscador de notas, historial de versiones, temporizador de entrenamiento y otros). Los que no se cerraban con Escape ahora sí, salvo los exámenes, la revisión del plan y el registro obligatorio de la sesión.
- Vista General: sin hábitos muestra 0/0 en lugar de un 0/5 inventado.
- Vista General: se quitaron las iniciales fijas «YN» del panel de hábitos; no eran de nadie.
- Dependencias: KaTeX actualizado a la 0.19.1, que corrige una vulnerabilidad de severidad baja (GHSA-238p-pmpm-9mq7).
- Vista General: el panel de hábitos y las issues terminadas ya no mezclan inglés y español.
- Mentor: crear o renombrar una asignatura, mover temas a una nueva, y renombrar o mover la carpeta de un tema ahora piden el nombre en un diálogo de la app. Antes esos botones fallaban porque la app de escritorio no admite el aviso del navegador.
- Alimentación: los iconos de los botones pequeños (flechas de día, agua, editar y eliminar) ya no salen aplastados.
- Seguridad de los datos: un archivo JSON dañado de la vault (cortado por un cierre inesperado o con marcas de conflicto de sincronización) ya no se borra con el siguiente guardado. Queda una copia junto a él como `<nombre>.json.corrupt-<fecha>`.
- Seguridad de los datos: Ctrl+R guarda los cambios pendientes antes de reiniciar. Cerrar una ventana o una pestaña, salir o cambiar de vault pregunta antes si una nota no se pudo guardar (por ejemplo, en conflicto con la versión del disco).
- Editor: escribir ya no se traba en vaults grandes. En una vault de ~10.000 notas cada autoguardado congelaba la app 2–3 s (el proceso principal releía planes, temas y estadísticas porque tomaba su propio guardado por un cambio de fuera). Ahora la app reconoce sus propios guardados, no refresca el árbol por ellos, y la foto de temas se calcula en una sola pasada en vez de una por tema × ejercicio × nota. Medido en una vault de 10.000 notas: 129–190 ms por tecla → 30 ms (igual que una vault vacía).
- Mentor: la sincronización del plan ahora detecta las piezas nuevas de las áreas de **lenguaje** (`2.1 Python`, `2.2 JavaScript`, `2.3 TypeScript`) y de cualquier área que ya esté en el plan, y las añade junto a sus hermanas (mismo subplan y grupo que su capítulo). Antes el aviso de «capítulos gruesos» no se iba nunca tras desglosar un lenguaje.
- Mentor: la sincronización ya no marca como «ofrecidos» los temas que no cupieron en su tope de 400 por vuelta; el resto se añade en la siguiente en vez de perderse.

## [0.1.0] - 2026-11-01

### Añadido
- Primera versión pública del código bajo GPL-3.0-or-later.
- Documentación pública con MkDocs, sitio web y archivos de comunidad.
- Skills: panel para ver y editar las instrucciones de generación, con historial de 3 versiones y detección automática de piezas desactualizadas.
- Mentor: el plan se ajusta siempre a las fechas de inicio y fin, y cada asignatura muestra el ritmo necesario.
- Teoría de los temas organizada en tres módulos funcionales: qué es, cómo se organiza y cómo actúa en el mundo real.

### Cambiado
- Licencia: de Apache-2.0 a GPL-3.0-or-later.
- Vista General: la racha, el ahorro y las gráficas muestran datos reales (antes salían valores de ejemplo).
- Instalador de Windows con icono y nombre `NoteVault-Setup-<versión>.exe`.

### Corregido
- El paso a paso de JavaScript ya no agota el tiempo en programas largos.
