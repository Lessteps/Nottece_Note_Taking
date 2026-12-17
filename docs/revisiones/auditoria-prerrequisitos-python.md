# Revisión inicial de prerrequisitos — Python

Se revisaron **709 ejercicios de 32 temas**. **148 ejercicios** contienen una o más llamadas seleccionadas que no se mencionan en la explicación o los ejemplos de su propio tema. Son candidatos para investigar, no errores confirmados.

La comprobación no lee los temas anteriores ni prueba que una mención sea una enseñanza suficiente. Tampoco detecta todas las funciones, métodos, operadores, conceptos o problemas pedagógicos. Por tanto, un tema sin candidatos no queda aprobado automáticamente.

La corrección del primer tema incorpora una explicación de `input()` y una referencia previa en el ejercicio señalado; no se borraron ni modificaron sus intentos. La auditoría se ejecutó después de esa corrección.

## Resultados por tema

| Tema | Ejercicios | Candidatos |
| --- | ---: | ---: |
| 2.1.0 Getting started with Python | 11 | 0 |
| 2.1.0.1 Installing Python, REPL, running scripts, input-output and reading tracebacks | 9 | 0 |
| 2.1.1 Project structure, virtual environments and imports | 17 | 0 |
| 2.1.1.1 Python virtual environments with venv | 36 | 0 |
| 2.1.1.2 Modules and the import statement | 40 | 0 |
| 2.1.1.3 Packages and __init__.py | 72 | 0 |
| 2.1.1.4 The __name__ == '__main__' guard | 72 | 0 |
| 2.1.2 Variables, primitive types and conversions | 12 | 0 |
| 2.1.2.1 Variables, naming and dynamic typing | 12 | 0 |
| 2.1.2.2 Integers and floating-point numbers | 12 | 2 |
| 2.1.2.3 Booleans and truthiness | 11 | 0 |
| 2.1.2.4 Type conversion and NoneType | 12 | 0 |
| 2.1.3 Operators and expressions | 12 | 0 |
| 2.1.3.1 Arithmetic and augmented assignment operators | 12 | 0 |
| 2.1.3.2 Comparison and identity operators | 12 | 2 |
| 2.1.3.3 Logical and membership operators | 12 | 2 |
| 2.1.4 Functions | 12 | 3 |
| 2.1.4.3 Variadic arguments with args and kwargs | 3 | 0 |
| 2.1.5 Control flow and loops | 24 | 7 |
| 2.1.6 Exception handling | 24 | 16 |
| 2.1.7 Lists, tuples, sets and dictionaries | 24 | 18 |
| 2.1.8 Strings | 24 | 6 |
| 2.1.9 The collections module | 24 | 10 |
| 2.1.10 Classes and encapsulation | 24 | 13 |
| 2.1.11 Inheritance, polymorphism and abstract classes | 24 | 5 |
| 2.1.12 Dataclasses and enums | 24 | 9 |
| 2.1.13 Generators and iterators | 24 | 10 |
| 2.1.14 Higher-order functions and functools | 24 | 12 |
| 2.1.15 Decorators | 24 | 5 |
| 2.1.16 Context managers | 24 | 10 |
| 2.1.17 Files, pathlib and serialization | 23 | 9 |
| 2.1.19 Essential standard library | 19 | 9 |

El detalle de cada archivo y las llamadas señaladas está en `auditoria-prerrequisitos-python.json`.

## Cómo resolver cada candidato

1. Revisar el enunciado, las pistas, la solución y la rúbrica; identificar qué debe saber el estudiante y en qué nota y sección se enseña.
2. Si la teoría solo lo menciona, explicar el mínimo necesario con un ejemplo distinto antes de la práctica, o cambiar el ejercicio para que use únicamente lo explicado.
3. Si depende de otro tema, enlazar la sección exacta y verificar la secuencia; no suponer que el estudiante lo completó.
4. Comprobar el ejercicio y sus datos en el ejecutor. Revisar la solución y la rúbrica junto con el enunciado.
5. Conservar los identificadores, borradores e historial de intentos. La revisión automática no sustituye el criterio pedagógico ni autoriza la eliminación en bloque.

Regenerar solo los ejercicios que, tras la revisión, no puedan repararse con una explicación previa o un cambio acotado. El informe es una fotografía local y puede actualizarse ejecutando `python tools/audit_python_exercises.py <vault> --output <ruta-fuera-de-la-vault>.json` desde `frontend`.
