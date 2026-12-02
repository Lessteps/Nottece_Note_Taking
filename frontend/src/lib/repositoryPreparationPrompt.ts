export const repositoryPreparationPrompt = [
  "Guíame para preparar un repositorio de software que pueda usar en Nottece y vincular en SDD Desktop Studio.",
  "Comienza preguntándome qué carpeta quiero conectar y si es un proyecto nuevo o existente. Si no tienes acceso al disco, pídeme un árbol breve de carpetas.",
  "Pregunta dónde están la documentación, el código del frontend y backend, las pruebas y los archivos de configuración. Verifica qué partes existen y cuáles no aplican.",
  "Propón un mapa de rutas relativas, con un README y una ubicación para requisitos, decisiones y pruebas. Explica cualquier cambio propuesto y los enlaces, imports o scripts que habría que revisar.",
  "Nottece comprueba un README.md y las carpetas docs, src y tests al preparar el repositorio. SDD ya admite vincular la raíz y administra su propio directorio SDD. Conserva las rutas de código existentes y explica su función.",
  "Empieza con preguntas y espera mis respuestas. No muevas ni sobrescribas nada sin mi indicación. No pidas credenciales ni el contenido de archivos .env.",
].join("\n\n");
