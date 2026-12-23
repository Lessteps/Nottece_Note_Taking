# Módulos de la comunidad

*[Read in English](README.md)*

Módulos hechos por cualquier persona. Aparecen en **Tienda → Comunidad** cuando el dueño de este repositorio los aprueba.

## Qué es un módulo

Un solo archivo HTML con su código y sus estilos dentro, de hasta 1 MB. Funciona aislado, en su propio proceso: **sin internet, sin acceso a archivos, sin bibliotecas externas y sin `eval`**. Tampoco hay `localStorage`, WebRTC ni acceso a marcos internos: guarda los datos con `storage.set`. Las imágenes y fuentes van dentro del archivo como `data:`.

Empieza por [`ejemplo/ejemplo-1.0.0.html`](ejemplo/ejemplo-1.0.0.html).

## Qué puede pedirle a la app

`notevault.request(método, ...argumentos)` devuelve una promesa. Si algo no está permitido, la rechaza con un mensaje.

| Método | Permiso | Devuelve |
|---|---|---|
| `storage.get` | ninguno | Sus datos guardados, o `null` |
| `storage.set`, `valor` | ninguno | Guarda cualquier JSON, hasta 5 MB, en la bóveda abierta |
| `notes.list` | `notes:read` | `[{ path, title }]` |
| `notes.read`, `ruta` | `notes:read` | `{ path, title, content }` |
| `notes.create`, `título`, `contenido` | `notes:create` | `{ path }`. Nunca reemplaza una nota; hasta 20 por minuto |

Pide solo lo que uses: la persona acepta cada permiso antes de instalar.

## Proponer un módulo

1. Añade `community-modules/<id>/<id>-<versión>.html`. El id tiene de 3 a 40 caracteres: minúsculas, números y guiones.
2. Añade su entrada a `modules` en `catalog.json`, con los mismos campos que el ejemplo del [README en inglés](README.md#propose-a-module) y ninguno más. `wc -c <archivo>` da el tamaño y `sha256sum <archivo>` la huella.
3. Compruébalo con `cd frontend && npx vitest run src/api/communityModules.test.ts`.
4. Abre un pull request.

Para una versión nueva añade un **archivo nuevo** y cambia la entrada. No edites un archivo ya publicado: la app lo rechazaría. Las actualizaciones se instalan solas, salvo que pidan un permiso nuevo.

## Revisión (mantenedores)

Fusionar en `main` publica el módulo. Antes, comprueba que:

- el código se puede leer: nada minificado, codificado ni oculto;
- hace lo que dice su descripción y usa todos los permisos que pide;
- no imita a NoteVault ni pide contraseñas.

Para retirar una versión, quita su entrada y añade su `sha256` a `blocked`. Las copias instaladas dejan de abrirse la próxima vez que cada persona abra la Tienda con conexión. Sus datos se quedan en la bóveda.
