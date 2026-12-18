import { describe, expect, it } from "vitest";
import {
  buildWebChatAtomicPrompt,
  parseFullWebChatResponse,
  validateAtomicWebSubmission,
} from "./atomicWebTemplate";

const VALID_WEB_RESPONSE = `
## 1. TEORÍA
### Concepto
Los tipos TEXT y VARCHAR en PostgreSQL almacenan cadenas de caracteres de longitud variable con rendimiento equivalente en disco y memoria.

### Ejemplo
\`\`\`sql
CREATE TABLE users (id INT PRIMARY KEY, email VARCHAR(255) NOT NULL, bio TEXT);
\`\`\`

### Trampa común
Usar CHAR(n) para textos variables desperdicia espacio rellenando con espacios en blanco al final.

## 2. EJERCICIO 1 (Guiado)
### Título
Crear tabla de perfiles con TEXT y VARCHAR
### Enunciado
Crea una tabla profiles con id INT PRIMARY KEY, username VARCHAR(50) NOT NULL UNIQUE y bio TEXT.
### Solución
CREATE TABLE profiles (id INT PRIMARY KEY, username VARCHAR(50) NOT NULL UNIQUE, bio TEXT);

## 3. EJERCICIO 2 (Práctica)
### Título
Filtrar emails normalizados
### Enunciado
Escribe una consulta SELECT que devuelva id y LOWER(TRIM(email)) AS clean_email de la tabla users.
### Solución
SELECT id, LOWER(TRIM(email)) AS clean_email FROM users;
`.trim();

describe("atomicWebTemplate — Standard Template Validation & Parser", () => {
  it("generates a self-contained Web Chat prompt with required headings", () => {
    const prompt = buildWebChatAtomicPrompt({
      space: "Programación",
      area: "Databases",
      phaseTitle: "Phase 04",
      phaseOrder: 4,
      title: "Text and string data types",
      atomOrder: 2,
      language: "sql",
      prerequisites: ["Decimal types"],
    });
    expect(prompt).toContain("## 1. TEORÍA");
    expect(prompt).toContain("### Concepto");
    expect(prompt).toContain("### Trampa común");
    expect(prompt).toContain("## 2. EJERCICIO 1");
  });

  it("rejects arbitrary or random pasted text that does not follow the standard template", () => {
    const res = validateAtomicWebSubmission({
      theory: "Hola mundo esto es un archivo cualquiera que no sigue ninguna plantilla.",
      exampleCode: "",
      exercises: [{ id: "1", title: "Ex", mode: "guided", statement: "corto", solution: "" }],
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(4);
    expect(res.errors.some((e) => e.includes("encabezado estándar"))).toBe(true);
    expect(res.errors.some((e) => e.includes("Trampa común"))).toBe(true);
    expect(res.errors.some((e) => e.includes("solución"))).toBe(true);
  });

  it("parses and validates a compliant Web Chat response (theory + 2 exercises)", () => {
    const parsed = parseFullWebChatResponse(VALID_WEB_RESPONSE);
    expect(parsed.exampleCode).toContain("CREATE TABLE users");
    expect(parsed.exercises).toHaveLength(2);
    expect(parsed.exercises[0]!.mode).toBe("guided");
    expect(parsed.exercises[1]!.mode).toBe("practice");

    const validation = validateAtomicWebSubmission(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(validation.extractedPitfall).toContain("CHAR(n)");
  });
});
