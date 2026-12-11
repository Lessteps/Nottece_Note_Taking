import { CEFR_LEVELS } from "../../core/english/mining.js";
import { EnglishVocabularyManager } from "../../core/englishVocabularyManager.js";
import { ApiError } from "../../core/errors.js";
import { isIsoDate } from "../../core/practice/reviewSchedule.js";
import type { AppState } from "../appState.js";

export function englishVocabularyApi(app: AppState) {
  return {
    en_vocab_add(word: string, meaning = "", level = "B1", nextReview = ""): Record<string, unknown> {
      const w = String(word ?? "").trim().slice(0, 80);
      if (!w) throw new ApiError("Escribe la palabra.");
      const lvl = String(level || "B1").toUpperCase();
      if (!CEFR_LEVELS.includes(lvl)) throw new ApiError("Nivel inválido.");
      const when = String(nextReview ?? "").trim();
      if (when && !isIsoDate(when)) throw new ApiError("La fecha no es válida.");
      const item = new EnglishVocabularyManager(app.root).addWord(w, String(meaning ?? "").trim().slice(0, 300), { level: lvl, next_review: when });
      return { ok: true, id: item.id, word: item.word, next_review: item.next_review };
    },
  };
}
