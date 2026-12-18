# 08. CI/CD & Environments Strategy

**Fase:** 05 — Diseño Arquitectónico  
**Entregable:** 08  
**Proyecto:** NoteVault (Electron Desktop: Windows, Linux, macOS)

---

## 1. Estrategia de Integración Continua y Despliegue Multiplataforma

```mermaid
flowchart TD
    subgraph Pipeline de Integración Continua (CI)
        TRIGGER["Git Push / PR a rama main"] --> LINT["1. Typecheck (App y Main)<br/>npm run typecheck"]
        LINT --> TEST["2. Suites de Pruebas Unitarias e Integración<br/>npx vitest run"]
        TEST --> BUILD["3. Empaquetado Vite (Renderer + Electron)<br/>npm run build"]
    end

    subgraph Pipeline de Despliegue (CD)
        BUILD --> BUILD_WIN["Compilar Windows<br/>NSIS (.exe) y Portable (.exe)"]
        BUILD --> BUILD_LIN["Compilar Linux<br/>AppImage y Debian (.deb)"]
        BUILD --> BUILD_MAC["Compilar macOS<br/>Desde fuente (electron-builder)"]
    end
```

### Ambientes Operativos
- **Local Dev:** Servidor Vite con HMR para React y recarga del proceso principal Electron (`npm run electron:dev`, requiere Node.js 22.22+).
- **CI Runner:** Runners de GitHub Actions (Ubuntu / Windows) donde se validan tipos TypeScript (`tsc --noEmit`), suites de pruebas Vitest y empaquetado de producción.
- **Release:** Binarios empaquetados con `electron-builder` publicados en GitHub Releases tras superar las compuertas de pruebas.

---

## 2. Marco Conceptual: Pipeline Automatizado de CI/CD

<div class="entity-card">

1. **Entidad principal e independiente.**
2. **Es la entidad líder del conjunto de datos:** posee un identificador global único que modela el flujo de integración continua (`cicd_pipeline_id`: `PIPELINE-MULTI-PLATFORM-BUILD`) consultado en las auditorías de DevOps.
3. **Existe por sí misma en la configuración de automatización (`.github/workflows/`) sin depender del entorno de desarrollo local**, y es la única responsable de garantizar que ningún binario se publique si falla una sola prueba.
4. **Punto de entrada y límite de consistencia:** Sella la inmutabilidad de los releases de producción.

</div>
