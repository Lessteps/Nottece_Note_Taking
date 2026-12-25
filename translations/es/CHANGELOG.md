# Cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Las versiones siguen [SemVer](https://semver.org/lang/es/).

## [Sin publicar]

### Cambiado
- **Notas y Tareas ahora son módulos**: los dos vienen instalados y puedes desinstalar desde la Tienda los que no uses. Se vuelven a instalar sin conexión. El Calendario siempre está.
  - Desinstalar Notas nunca toca tus notas, y los demás módulos siguen abriendo las que usan. Se van su explorador, las etiquetas, el grafo, la nota diaria y las plantillas.
  - Tus tareas siguen en la bóveda, salvo que elijas moverlas a la papelera.

### Corregido
- Vista General: crear una tarea o desmarcarla fallaba con «Estado inválido.». Además, las tareas de hoy siguen en la lista al completarlas, para poder deshacer una marca por error.
- El número de Tareas en la barra lateral cuenta solo las de hoy sin completar.
- Tareas: un recordatorio también aparece como notificación del escritorio, una sola vez, y al hacer clic abre Tareas. Las tareas ya completadas no avisan.
- Los módulos instalados vuelven a usar el sistema: elegir una carpeta en Proyectos, añadir fotos y videos en Ejercicio y abrir enlaces desde el Navegador Web.
- Calendario: la hora dentro de cada evento se lee mejor en el tema claro.

## [0.2.0] - 2026-12-22

Si vienes de la 0.1.0: Ejercicio, Finanzas, Alimentación, Proyectos, Metas, Hábitos, Mentor y el reproductor de inglés ya no vienen incluidos. **Tus datos siguen en tu bóveda**; al abrir la app te ofrece instalar los que usabas.

### Añadido
- **Módulos opcionales**: Ejercicio, Finanzas, Alimentación, Proyectos, Metas, Hábitos, Mentor, el reproductor de inglés y una plantilla de actas de reunión ahora se instalan por separado, para que cada persona tenga solo lo que usa. Al desinstalar uno eliges qué hacer con sus datos: conservarlos, para que vuelvan si lo reinstalas, o moverlos a la papelera de la bóveda. **Tienda → Papelera** los restaura, los elimina de forma definitiva o vacía toda la papelera para liberar espacio.
- Ejercicio: registro de cada serie, con RPE/RIR; sesiones con inicio, fin y resumen; superseries y circuitos; rutinas con nombre para cualquier día; cardio por tiempo, distancia y ritmo.
- Ejercicio: cargas sugeridas, aviso de récords, detección de descarga, series semanales por músculo, calculadora de discos, medidas corporales y fotos de progreso.
- Ejercicio: un registro de cómo amaneces que adapta la sesión de hoy y explica por qué, recordatorios de escritorio e importación de tu historial desde un CSV de Strong o Hevy.
- Finanzas: cuentas, transferencias, tarjetas de crédito, movimientos divididos y etiquetas.
- Finanzas: escáner de facturas (cámara, imagen pegada, PDF o tu teléfono con un código QR en la red local) con una galería de facturas.
- Finanzas: cuánto puedes gastar sin pasarte, traspaso del presupuesto al mes siguiente y próximos pagos, con avisos que se pueden apagar.
- Finanzas: historial del patrimonio, plan para pagar deudas, proyección del flujo de caja y un resumen ejecutivo con varias monedas y reglas automáticas.
- Mentor: **Atomic Learning**, un camino de lecciones cortas donde cada fase se abre al dominar la anterior, con repaso espaciado, exámenes de fase y un portafolio opcional en tu propio repositorio de GitHub.
- Mentor: **Skill Gym**, práctica por habilidad con ejecución de ejercicios, cola de repaso y exámenes.
- Mentor: un mapa de proyectos de todo el plan, un buscador en todas las áreas y temas, y un modo de prueba que no guarda nada.
- Práctica: un editor de código con terminal en vivo dentro de los ejercicios, y corrección local sin IA cuando la respuesta se puede comprobar sola.
- Calendario y Metas: planifica tus metas diarias en las horas libres del día y vincula metas con las fases de un plan del Mentor.
- Sesión: las pestañas abiertas, los borradores y la posición se conservan al recargar la app con Ctrl+R.
- Mentor: un **temario general** siempre al día para IAs y personas — `00 Master syllabus.md` y su gemelo JSON en cada espacio de estudio. Un solo archivo con cada ruta (plan) → área → asignatura → tema → pieza, con número, tiempo, semana del plan y estado (teoría, mapa, práctica, ejercicios, hecho), más la biblioteca de temas que no están en ningún plan. La app lo reescribe cada vez que se sincroniza el plan (solo si cambió) y se puede regenerar con `mentor_master_syllabus`.
- Mentor: crear un plan con otra IA (Antigravity o un chat) sin clave de API ni modelo local. NoteVault escribe el pedido en la bóveda y valida la respuesta antes de crear el plan.
- **Configuración** es ahora una sola ventana para toda la app, con secciones y buscador: bóveda, tema y tamaño de la interfaz, IA, avisos, atajos de teclado, módulos, rendimiento, y versión con un botón para buscar actualizaciones. Puedes elegir la carpeta de las notas diarias, su plantilla y la carpeta de plantillas de cada bóveda. Se abre con `Ctrl+,`.
- **IA de tu equipo**: Configuración → Inteligencia artificial encuentra lo que ya tienes y lo conecta con un clic, sin API key: Claude Code, Codex, Antigravity (su CLI `agy`) y OpenCode 2 con la sesión que ya tienen, y Ollama, LM Studio, Jan y otros servidores locales encendidos. Las herramientas instaladas se usan como un chat: no pueden ejecutar comandos ni cambiar tus archivos. Cada proveedor conserva ahora su propia clave, dirección y modelo.
- **Un chat que hace cosas**: cuéntale varias cosas juntas al asistente («Gasté 15.000 en el súper, mañana entreno a las 7 y el viernes pago la luz») y te propone cada cambio en una tarjeta, en cualquier módulo que tengas instalado: tareas, calendario, notas, vocabulario, Ejercicio, Finanzas, Alimentación, Proyectos, Metas, Hábitos, tiempo de estudio en Mentor y textos para el reproductor de inglés. Aplícalas una por una o todas juntas, y deshaz la que quieras; deshacer nunca pisa lo que cambiaste después. El chat no ve nada de un módulo hasta que lo permites, y te dice si va a tu proveedor o se queda en tu equipo. **Configuración → Inteligencia artificial → Permisos** lo reúne todo: en cada módulo, nada, solo ver, o ver y proponer cambios; si puede navegar solo; si recibe la nota abierta; y lo que siempre te pregunta.
- **El chat conoce todo tu historial y maneja la app**: pregunta por cualquier fecha en cualquier módulo («¿cuánto gasté en marzo?», «¿cuántas veces entrené este año?») y lo busca y lo suma antes de contestar, enseñándote qué consultó. Busca y lee todas tus notas, y puede corregir, mover, renombrar o borrar una. Puede borrar metas, proyectos, hábitos, planes de estudio y otras cosas grandes. Cambia el tema, el tamaño y otros ajustes, instala o quita módulos y te lleva a cualquier pantalla. Todo sigue siendo una tarjeta que tú aceptas, y lo borrado se puede deshacer. Nunca ve tus claves de IA, nunca cambia sus propios permisos, y te muestra la dirección completa de una página antes de abrirla.
- **El chat usa el navegador contigo**: pide «búscame una receta de pan y dime cuánto tarda» y busca, entra en un resultado, baja, vuelve atrás, sigue enlaces, pulsa botones y rellena formularios. Cada página, clic y formulario es una tarjeta que muestra a dónde va y todo lo que va a escribir; cuando la aceptas, el chat lee lo que salió y sigue solo. Cuando tiene que averiguar algo, **basta un permiso para toda la tarea**: busca, lee varios resultados a la vez y contesta, y sigue preguntando antes de pulsar botones, enviar formularios o abrir otras direcciones. Puedes detenerlo en cualquier momento. Busca en Google, y sigue en DuckDuckGo si Google pide una prueba de robot; el buscador se elige en Configuración → General. Leer, bajar y volver atrás no piden tarjeta. Las contraseñas, las tarjetas, los códigos y las pruebas de robot los escribes siempre tú.
- **Las páginas sin fondo se leen en el tema oscuro**, y abrir otra vez una dirección que habías dejado te lleva de vuelta a ella.
- **Instrucciones para la IA**: pasan de la barra derecha a Configuración, dentro de Inteligencia artificial. Además de notas, mapas, práctica y ejercicios, ahora puedes cambiar cómo se crean el temario y los temas nuevos, volver al texto original, y agregar, cambiar o eliminar tus propias instrucciones. Lo que no guardaste se conserva al cerrar la ventana.
- **Tienda**, en la barra derecha: todos los módulos con su descripción, tamaño y estado, un buscador y filtros, y botones para instalarlos, abrirlos, actualizarlos o desinstalarlos. Las descargas muestran su progreso y se pueden cancelar. Cada módulo tiene una ficha con capturas, qué hace y qué datos guarda.
- **Módulos de la comunidad** en la Tienda: cualquiera puede proponer uno, y solo aparece después de revisarlo. Funcionan aislados, sin internet y solo con los permisos que aceptes. Mira [`community-modules/`](../../community-modules/README.es.md).
- **Complementos** en la Tienda, un apartado para lo que sirve en toda la app. El **navegador web** ahora es uno de ellos: instálalo solo si lo usas. Tus marcadores, tu historial y tus límites siguen en tu bóveda, y sin él los enlaces se abren en tu navegador.
- **Dictado por voz**, otro complemento: un micrófono en todos los chats de la app. Habla en español o en inglés y tus palabras se escriben en el cuadro para que las revises antes de enviarlas. Funciona sin internet y tu voz no sale de tu equipo. Elige entre **tres modelos de voz** y cambia cuando quieras: uno preciso que distingue los dos idiomas solo (672 MB) y dos ligeros para equipos con poca memoria, en español (132 MB) y en inglés (287 MB).
- **Proyectos, ahora con un método de trabajo**: empieza con una plantilla (software, marketing, clases, eventos o clientes), deja en el backlog lo que aún no planificas y trabaja por ciclos de 1, 2 o 4 semanas, en los que lo que no terminas pasa solo al siguiente. **Mi trabajo** reúne lo vencido, lo de hoy y lo bloqueado de todos los proyectos. Las tareas pueden tener responsable, esperar a otras tareas y guardar comentarios y un historial de cada cambio. Los proyectos que ya tienes funcionan como antes; compartir un proyecto con otras personas todavía no está disponible.
- **Proyectos de software**: épicas con color y avance, historias («Como… quiero… para…»), criterios de aceptación, puntos de esfuerzo y errores con su gravedad y los pasos para repetirlos. Los tiene un proyecto que empieza con la plantilla de software o que lo activa en sus ajustes; los demás siguen igual.
- **De Jira a NoteVault, y de una idea a una épica**: importa lo que exportas de Jira, o cualquier CSV con una tarea por fila, como un proyecto con sus claves, épicas, personas, puntos y versiones, viendo antes lo que se va a crear. En un proyecto de software, tu IA convierte una idea en una épica con sus historias, puntos y criterios de aceptación; la corriges antes de crear nada, y también sirve copiando y pegando con cualquier otra IA.
- **Proyectos que avanzan solos**: una **bandeja** guarda lo que anotas rápido hasta que decides si va al backlog, a un ciclo o se descarta; mientras tanto no cuenta como trabajo. El tablero se puede dividir en **carriles** por épica, responsable o prioridad, con tarjetas detalladas o compactas. Y las **reglas automáticas** hacen la rutina: cerrar una épica cuando se termina todo lo que tiene, subir la prioridad de lo que vence o asignar a alguien lo que entra en una columna. Ninguna está activa hasta que la agregas, y el historial de cada tarea cuenta lo que hizo una regla.
- **Un proyecto nuevo que ya empieza con algo**: elige qué vas a empezar entre ocho plantillas (software, marketing, diseño, clientes, clases, evento, personal o en blanco) y mira cómo se arma tu tablero mientras le pones nombre. Cada una trae sus columnas, primeras tareas, tipos, campos y reglas automáticas, y te quedas solo con lo que quieras. Con una fecha de entrega, las primeras tareas reciben la suya, contando hacia atrás.
- **Proyectos que se adaptan a tu equipo**: tipos de tarea y campos propios, como Cliente o Canal; filtros guardados con un nombre, los mismos en el tablero y en la lista; y cambios en varias tareas a la vez, desde su estado hasta sus etiquetas.
- **Planificar y medir un proyecto de software**: versiones que escriben sus propias notas con lo que se terminó, un límite para cada columna que avisa al pasarse, una retrospectiva al terminar cada ciclo y una hoja de ruta de las épicas. El resumen muestra lo que queda del ciclo, la velocidad y cuánto tarda una tarea, y al planificar avisa si un ciclo tiene más puntos de los que sueles terminar.
- Bienvenida: la primera vez, una franja arriba pregunta qué módulos quieres usar. No bloquea la app y se puede omitir.
- **Actualizaciones de la app**: busca versiones nuevas, las descarga en segundo plano y las instala al cerrarla, o en el momento con **Reiniciar ahora**. El `.deb` pide antes tu contraseña, y la versión portátil solo avisa de que hay una nueva. Si vienes de la 0.1.0, instala esta versión a mano por última vez.
- Módulos: los que instalaste ahora se actualizan solos al actualizar la app. Sin conexión, la app abre igual, el módulo queda como «Actualización pendiente» con tus datos intactos y se reintenta solo.
- Módulos: si tu bóveda tiene datos de un módulo que no está instalado (por ejemplo, si vienes de la 0.1.0, que los traía todos), la app te ofrece instalarlo. «Ahora no» se recuerda.

### Cambiado
- El Calendario y el navegador se abren desde la tira del borde derecho, en todas las pantallas, en lugar de la barra lateral. Dentro del navegador, su botón muestra u oculta la lista de páginas. El Mentor se abre solo desde la barra lateral.
- Finanzas: diseño nuevo en todas las pantallas.
- Se puede estudiar sin Mentor: notas, temas, ejercicios y repasos se quedan en la app. Los planes, la agenda, el pomodoro y el chat de Mentor van con el módulo, y un plan que se estaba ejecutando queda en pausa hasta que lo vuelvas a instalar.
- Ejercicio: la hora de cada ejercicio en el calendario ahora es de Ejercicio, así que funciona sin Hábitos. Se conservan las que ya tenías.
- Metas: un diseño más simple, al estilo de Proyectos.
- Rendimiento: las pantallas se cargan solo cuando hacen falta, y hay menos trabas y menos uso de memoria en Mentor, Metas, Pomodoro y los paneles laterales.

### Eliminado
- El antiguo botón de dictado por voz del asistente, que siempre estuvo desactivado. El nuevo viene con el complemento Dictado por voz.
- La herramienta de captura de pantalla: su botón en la tira derecha y el atajo `Ctrl+Alt+S`. Pegar una imagen en una nota sigue funcionando, y las capturas que hiciste siguen en tu bóveda.

### Seguridad
- Todas las ventanas con acceso a las funciones de la app corren aisladas, y de cada petición se comprueba el origen y el contenido.
- Los ejercicios de lógica de Skill Gym corren aislados del resto del equipo.
- Navegador integrado: tus restricciones de sitios también valen para las páginas incrustadas en otras. Se rechazan las rutas que salen de la bóveda por enlaces simbólicos.
- Las carpetas y archivos de confianza ahora valen solo para la bóveda que los aceptó: puede que te los pida una vez más en tus otras bóvedas.
- La clave de IA también se cifra en escritorios Linux que no son GNOME ni KDE.

### Corregido
- Navegador web: **el límite diario de un sitio cierra la página cuando se acaba el tiempo**, no solo al abrir otra, y cuenta solo mientras la página está a la vista. Los marcadores, las visitas y el tiempo nuevos aparecen al momento; el historial guarda el título de cada página y los videos o secciones por los que pasas dentro de un sitio, y las reglas también los bloquean. Abrir un marcador ya no te devuelve a la página anterior.
- IA: tus propias instrucciones de una materia no llegaban a la IA cuando escribía notas, planes de práctica o ejercicios, y las de práctica largas se cortaban tras las primeras líneas. Ahora siempre se siguen.
- IA: los modelos nuevos de Claude y OpenAI rechazaban todos los mensajes por ajustes que ya no aceptan. Los modelos ofrecidos vuelven a ser los actuales (OpenAI retira `gpt-4o` el 14 de enero de 2027), Claude muestra los modelos de tu cuenta, y una clave incorrecta, un modelo retirado o una respuesta cortada ahora dicen qué hacer.
- Ejercicio: asignar la hora de un ejercicio en el calendario ya no borra las de los demás.
- Seguridad de los datos: los archivos se escriben en un solo paso, así que un corte de luz o un cierre inesperado ya no los deja a medias.
- Finanzas: el asistente puede programar gastos semanales, mensuales y anuales; fallaban con «Regla de repetición inválida».
- Finanzas: el asistente ya no edita ni borra un movimiento que no puede identificar con certeza.
- Fechas: «hoy» es siempre tu día local, no el de UTC.
- Bóveda: los archivos cambiados o borrados fuera de la app aparecen sin reiniciarla.
- Legibilidad: en el tema claro, los textos de color (importes, categorías, etiquetas, macronutrientes, eventos del calendario, código), también en los diálogos y los ejercicios, ahora son lo bastante oscuros para leerse, según el contraste 4,5:1 de WCAG AA. El texto secundario también se lee mejor en los dos temas. Una prueba automática recorre las pantallas principales de cada módulo para que siga así.
- Hábitos: en el tema claro, los títulos de la vista diaria y de la matriz de actividad salían blancos sobre beige, y los días vacíos de la matriz, negros.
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
