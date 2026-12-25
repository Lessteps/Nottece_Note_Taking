import {
  block, counted, lines, listed, objectOf, pick, requiredText, says, textOf, unknownAction, type AssistantSkill,
} from "../../core/assistantSkill.js";
import { CEFR_LEVELS } from "../../core/english/mining.js";
import { EnglishVocabularyManager } from "../../core/englishVocabularyManager.js";
import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import type { AppState } from "../appState.js";
import { englishVocabularyApi } from "../modules/englishVocabulary.js";

const SHOWN = 30;

export function vocabularySkill(app: AppState): AssistantSkill {
  const words = () => new EnglishVocabularyManager(app.root).allWords();
  return {
    id: "vocabulario",
    name: "Vocabulario de inglés",
    fence: "vocabulario-action",
    writes: [".notevault/estudio/vocabulario"],
    context() {
      const all = words();
      return all.length ? `${all.length} palabras guardadas. Algunas: ${all.slice(-SHOWN).map((w) => w.word).join(", ")}.` : "Todavía no hay palabras guardadas.";
    },
    asks: [
      "Buscar entre sus palabras, con su significado (\"due\": true son las que toca repasar hoy):",
      block("vocabulario-consulta", { text: "run", level: "B1", due: true }),
    ].join("\n"),
    ask(q) {
      const level = textOf(q.level).toUpperCase();
      const today = todayIso();
      const found = words().filter((w) => (!level || w.level === level) && (q.due !== true || !w.next_review || w.next_review <= today) && says(q.text, w.word, w.meaning, w.topic));
      if (!found.length) return "No hay palabras así.";
      return listed(counted(found.length, "palabra", "palabras"), found.map((w) => `${w.word}: ${w.meaning || "sin significado"} · ${w.level}${w.next_review ? ` · repaso ${w.next_review}` : ""}${w.examples.length && found.length <= 15 ? ` · ${w.examples.slice(0, 2).join(" / ")}` : ""}`), 200);
    },
    guide: [
      "Guardar una palabra o expresión en inglés para repasarla (\"level\" de A1 a C2):",
      block("vocabulario-action", { action: "add_word", word: "run into", meaning: "encontrarse con alguien por casualidad", level: "B1" }),
      "Borrar una palabra, solo si lo pide:",
      block("vocabulario-action", { action: "delete_word", word: "palabra exacta" }),
    ].join("\n"),
    prepare(p) {
      if (p.action === "delete_word") {
        const w = pick(words().map((x) => ({ ...x, name: x.word })), p.word, "palabra");
        return { title: "Borrar palabra", danger: true, lines: lines(["Palabra", w.word], ["Significado", w.meaning]), run: () => void new EnglishVocabularyManager(app.root).removeWord(w.id) };
      }
      if (p.action !== "add_word") return unknownAction(p.action);
      const w = objectOf(p.word, p);
      const word = requiredText(w.word, "Falta la palabra.", 80);
      const level = textOf(w.level).toUpperCase() || "B1";
      if (!CEFR_LEVELS.includes(level)) throw new ApiError(`El nivel «${level.slice(0, 10)}» no existe.`);
      if (words().some((x) => x.word.toLowerCase() === word.toLowerCase())) throw new ApiError(`«${word}» ya está en tu vocabulario.`);
      const meaning = textOf(w.meaning, 300);
      return {
        title: "Nueva palabra",
        lines: lines(["Palabra", word], ["Significado", meaning], ["Nivel", level]),
        run: () => void englishVocabularyApi(app).en_vocab_add(word, meaning, level),
      };
    },
  };
}
