# Paquetes de módulos opcionales de NoteVault

## Piloto: Acta de reunión

1. Abre la **Tienda** desde la barra lateral o desde **Configuración → Módulos** y busca **Acta de reunión**.
2. Pulsa **Instalar**. También puedes usar **Importar archivo oficial** y seleccionar [`acta-reunion.nvmodule`](./acta-reunion.nvmodule), sin editarlo.
3. Si quieres cambiar el título de las actas, edita **Título predeterminado** y pulsa **Guardar título**.
4. Pulsa **Crear acta** para generar y abrir una nota en la raíz de la bóveda actual.

**Desactivar** impide crear nuevas actas sin quitar el paquete. **Desinstalar** elimina el paquete del perfil local, pero conserva el título configurado, el último estado de activación y todas las notas creadas.

El paquete se entrega por separado, no forma parte de los archivos de la aplicación ni se instala por defecto. NoteVault valida su SHA-256 contra el catálogo local. Es una plantilla Markdown, no código ejecutable ni un plugin de terceros.

El instalador no pregunta por módulos ni los descarga. La primera vez, la app muestra una franja que pregunta cuáles usar; se puede omitir y no incluye esta plantilla. Una actualización conserva los paquetes y las preferencias que el usuario ya tenga; no vuelve a aplicar selecciones pendientes del asistente anterior.

La descarga oficial usa la etiqueta fija `module-acta-reunion-v1`, no la última release de la aplicación. Para publicar el paquete después de integrar los cambios en la rama por defecto, ejecuta manualmente el workflow **Publicar módulo Acta de reunión**. El workflow verifica los bytes locales, verifica el asset del borrador antes de publicarlo y comprueba la descarga pública. No publiques otros bytes bajo la misma etiqueta; una versión nueva necesita una etiqueta, un nombre de asset y un SHA-256 nuevos en `frontend/src/api/optionalModuleCatalog.json`.

Si el paquete aún no está publicado o no tienes conexión, usa la importación desde archivo. Para validar localmente los bytes del catálogo, ejecuta `node module-packages/verify-catalog.mjs` desde la raíz.
