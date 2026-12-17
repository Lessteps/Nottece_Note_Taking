import tempfile
import unittest
from pathlib import Path
from tools.audit_python_exercises import audit

class AuditTests(unittest.TestCase):
    def test_triage_does_not_treat_future_connections_as_explanation_or_attempts_as_exercises(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            topic = root / "Programación" / "2.1 Python" / "2.1.0 Inicio"
            exercise = topic / "Ejercicios" / "implement"
            exercise.mkdir(parents=True)
            (topic / "inicio.md").write_text("---\ntype: teorica\n---\n## Explanation\nUse print().\n## Connections\nLater: input().\n", encoding="utf-8")
            (exercise / "e.md").write_text("---\ntype: exercise\n---\n## Statement\nUse input() and print().", encoding="utf-8")
            old = exercise / "intento-001"
            old.mkdir()
            (old / "README.md").write_text("---\ntype: exercise\n---\nopen()", encoding="utf-8")
            report = audit(root)
            self.assertEqual(report["exercise_count"], 1)
            self.assertEqual(report["candidate_count"], 1)
            result = report["topics"][0]["exercises"][0]
            self.assertEqual(result["calls_detected"], ["input", "print"])
            self.assertEqual(result["not_mentioned_in_topic_explanation_or_examples"], ["input"])
            self.assertIn("No demuestra", report["limitations"])

if __name__ == "__main__":
    unittest.main()

