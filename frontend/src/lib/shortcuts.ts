/** They do something only with the Notes module. */
export const NOTES_SHORTCUTS = ["Ctrl+Shift+D", "Ctrl+Shift+\\"];

/** Every keyboard shortcut of the app, as Settings lists them. */
export const SHORTCUTS: Array<{ group: string; keys: Array<[keys: string, label: string]> }> = [
  { group: "En toda la app", keys: [
    ["Ctrl+,", "Configuración"],
    ["Ctrl+P", "Abrir nota rápida"],
    ["Ctrl+Shift+P", "Paleta de comandos"],
    ["Ctrl+Shift+D", "Nota diaria"],
    ["Ctrl+W", "Cerrar pestaña"],
    ["F2", "Renombrar el archivo abierto"],
  ] },
  { group: "Paneles y tamaño", keys: [
    ["Ctrl+\\", "Mostrar u ocultar la barra de módulos"],
    ["Ctrl+Shift+\\", "Mostrar u ocultar el explorador de notas"],
    ["Ctrl+Alt+\\", "Mostrar u ocultar el panel derecho"],
    ["Ctrl++", "Agrandar la interfaz"],
    ["Ctrl+-", "Achicar la interfaz"],
    ["Ctrl+0", "Volver al tamaño normal"],
  ] },
  { group: "Al escribir una nota", keys: [
    ["Ctrl+S", "Guardar"],
    ["Ctrl+E", "Cambiar entre lectura y edición"],
    ["Ctrl+B", "Negrita"],
    ["Ctrl+I", "Cursiva"],
    ["Ctrl+Shift+X", "Tachado"],
    ["Ctrl+K", "Insertar enlace"],
    ["Ctrl+L", "Casilla o marcar casilla"],
    ["Ctrl+Shift+T", "Insertar tabla"],
    ["Ctrl+F", "Buscar en la nota"],
    ["Ctrl+Z / Ctrl+Y", "Deshacer o rehacer"],
    ["Tab / Shift+Tab", "Aumentar o quitar sangría"],
  ] },
  { group: "Dibujo LaTeX", keys: [
    ["P", "Lápiz"],
    ["S", "Seleccionar"],
    ["T", "Texto"],
    ["E", "Borrador"],
    ["H", "Mover"],
    ["Supr", "Borrar lo seleccionado"],
  ] },
];
