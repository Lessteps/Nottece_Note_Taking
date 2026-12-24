# Navegador Web como complemento

El instalador modular no incluye las pantallas del navegador, sus métodos ni lo que el chat puede hacer con él. El paquete `web-*.nvmodule` debe coincidir con el instalador. Se añade desde «Tienda → Complementos → Navegador Web». El build de desarrollo sigue incluyéndolo.

Lo que abre y vigila las páginas (`electron/browserManager.ts`) usa Electron directamente y sigue en el núcleo, pero sin el paquete nada lo llama.

Sin él no aparecen el globo de la barra derecha, su entrada en la paleta, sus ajustes (Buscador y Navegar solo) ni su permiso del chat. Los enlaces se abren en el navegador del equipo, como siempre.

Al desinstalar se cierran su pestaña y la página abierta. Los marcadores, el historial, el tiempo de uso y las restricciones (`.notevault/web`) se conservan, salvo que la persona elija moverlos a la papelera de la bóveda. Las sesiones iniciadas en los sitios y la lista de páginas abiertas son de este equipo y no se borran.
