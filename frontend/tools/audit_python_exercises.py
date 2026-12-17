"""Read-only triage of Python exercises. Mentions are signals, not proof of teaching.

Usage: python tools/audit_python_exercises.py VAULT [--output REPORT.json]
Only scans Python exercise notes and their own topic's top-level theory notes.
No files in the vault are modified. No result is an automatic decision to regenerate.
"""
from __future__ import annotations
import argparse
import json
import re
from pathlib import Path

CALLS = ("input", "print", "open", "len", "range", "enumerate", "zip", "sum", "sorted", "int", "float", "str", "list", "dict", "set", "tuple", "abs", "min", "max")
CALL_RE = re.compile(r"(?<![\w.])(" + "|".join(CALLS) + r")\s*\(")

def exercise_file(file: Path) -> bool:
    try:
        text = file.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError):
        return False
    return bool(re.search(r"^type:\s*exercise\s*$", text.split("---", 2)[1] if text.startswith("---") and len(text.split("---", 2)) > 2 else "", re.M | re.I))

def teaching_text(file: Path) -> str:
    try:
        text = file.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError):
        return ""
    # Only Explanation and Examples: a glossary, connection to a future topic,
    # exercise or answer key cannot establish that the operation was taught.
    return "\n".join(match.group(1) for match in re.finditer(r"(?ims)^##\s+(?:Explanation|Examples|Explicaci[oó]n|Ejemplos)\s*\n(.*?)(?=^##\s|\Z)", text))

def audit(vault: Path) -> dict:
    vault = vault.resolve()
    python_root = vault / "Programación" / "2.1 Python"
    if not python_root.is_dir():
        raise ValueError("No existe la carpeta Programación/2.1 Python en esta vault")
    topics = []
    for topic in sorted((p for p in python_root.iterdir() if p.is_dir()), key=lambda p: p.name.casefold()):
        exercises_root = topic / "Ejercicios"
        if not exercises_root.is_dir():
            continue
        files = sorted((f for f in exercises_root.rglob("*.md") if not any(part.startswith("intento-") for part in f.relative_to(exercises_root).parts) and exercise_file(f)), key=lambda p: str(p).casefold())
        if not files:
            continue
        theories = [p for p in topic.glob("*.md") if re.search(r"(?im)^type:\s*teorica\s*$", p.read_text(encoding="utf-8-sig", errors="replace").split("---", 2)[1] if p.read_text(encoding="utf-8-sig", errors="replace").startswith("---") else "")]
        material = "\n".join(teaching_text(file) for file in theories)
        mentioned = set(CALL_RE.findall(material))
        exercises = []
        for f in files:
            content = f.read_text(encoding="utf-8-sig", errors="replace")
            calls = sorted(set(CALL_RE.findall(content)))
            missing = sorted(set(calls) - mentioned)
            exercises.append({"path": f.relative_to(vault).as_posix(), "calls_detected": calls, "not_mentioned_in_topic_explanation_or_examples": missing})
        topics.append({"topic": topic.relative_to(vault).as_posix(), "theory": [f.relative_to(vault).as_posix() for f in theories], "exercise_count": len(files), "candidates": sum(bool(e["not_mentioned_in_topic_explanation_or_examples"]) for e in exercises), "exercises": exercises})
    return {"scope": "Python: llamadas seleccionadas en notas de ejercicio y menciones en explicación/ejemplos del tema", "limitations": "Solo busca llamadas seleccionadas y menciones textuales. No demuestra que una función esté bien explicada o estudiada; no examina prerrequisitos anteriores, otros conceptos, ni decide si regenerar.", "topics_count": len(topics), "exercise_count": sum(t["exercise_count"] for t in topics), "candidate_count": sum(t["candidates"] for t in topics), "topics": topics}

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vault", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    data = audit(args.vault)
    result = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        target = args.output.resolve()
        if target.is_relative_to(args.vault.resolve()):
            raise ValueError("El informe debe guardarse fuera de la vault para mantener la revisión de solo lectura")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(result, encoding="utf-8")
        print(f"Temas: {data['topics_count']}; ejercicios: {data['exercise_count']}; candidatos: {data['candidate_count']}. Informe: {target}")
    else:
        print(result, end="")

if __name__ == "__main__":
    main()
