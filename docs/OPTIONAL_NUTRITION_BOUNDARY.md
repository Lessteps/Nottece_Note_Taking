# Alimentación como módulo opcional

La compilación de distribución (`npm run electron:build -- <directorio-nuevo>`, desde `frontend`) crea un instalador base y paquetes `.nvmodule` independientes para Alimentación, Finanzas y Ejercicio. `npm run build` sigue incluyendo los tres para desarrollo. Los paquetes de QA deben corresponder al instalador que los acompaña, aunque otra compilación muestre la misma versión.

Alimentación no requiere Ejercicio. Si ambos están presentes, el módulo conserva su integración con el perfil de Ejercicio. Sin Alimentación, Vista General no consulta su diario ni muestra su resumen, accesos o resultados de alimentos, y el proceso principal no registra sus operaciones. La desinstalación conserva los datos en la bóveda. Las exportaciones CSV de Alimentación y Finanzas comparten una utilidad del núcleo, no una dependencia entre módulos.

`nutrition-delivery.spec.ts` prueba el rechazo de un archivo modificado, la instalación sin Ejercicio, la creación de un registro de comida y agua, la conservación del diario byte por byte al desinstalar y la restauración en Vista General sin reiniciar. También comprueba que se puede añadir una nueva comida desde Vista General después de reinstalar y que persiste al abrir de nuevo la app. `node tools/verify-exercise-installer.mjs <app.asar> <modules>` verifica que las implementaciones de los tres módulos no están en el archivo base.

Para QA sin red, usa «Gestionar módulos → Alimentación → Importar archivo oficial». La descarga pública requiere publicar el instalador y los tres paquetes correspondientes, y probar la descarga desde un perfil limpio.
