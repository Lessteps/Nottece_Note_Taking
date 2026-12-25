import * as fs from "node:fs";
import * as path from "node:path";
import {
  answer, block, lines, listed, objectOf, pick, requiredText, says, textOf, unknownAction, type AssistantSkill,
} from "../../core/assistantSkill.js";
import { absolutePath, listSources, SOURCE_KIND_LABELS, SOURCE_KINDS, sourcesDir, type SourceKind } from "../../core/english/sources.js";
import { parseSubtitles } from "../../core/english/subtitles.js";
import { ApiError } from "../../core/errors.js";
import type { AppState } from "../appState.js";
import { englishPlayerApi } from "../modules/englishPlayer.js";
import { englishSpaceFolder } from "../modules/study.js";

const SHOWN = 30;

export function playerSkill(app: AppState): AssistantSkill {
  return {
    id: "player",
    name: "Reproductor de inglés",
    fence: "reproductor-action",
    get writes() {
      return [path.relative(app.root, sourcesDir(app.root)).split(path.sep).join("/"), `${englishSpaceFolder(app) ?? "Inglés"}/Fuentes`];
    },
    context() {
      const list = listSources(app.root);
      return list.length
        ? `Para escuchar y leer:\n${list.slice(0, SHOWN).map((s) => `- ${s.title} (${SOURCE_KIND_LABELS[s.kind]}${s.media ? "" : ", solo texto"})`).join("\n")}`
        : "Todavía no hay audios, videos ni textos.";
    },
    asks: [
      "Todo lo que tiene para escuchar y leer, o el texto completo de uno:",
      block("reproductor-consulta", { title: "título exacto" }),
    ].join("\n"),
    ask(q) {
      const list = listSources(app.root);
      if (!list.length) return "No hay audios, videos ni textos.";
      if (!textOf(q.title)) return listed("Para escuchar y leer", list.filter((s) => says(q.text, s.title)).map((s) => `${s.title} · ${SOURCE_KIND_LABELS[s.kind]}${s.media ? "" : " · solo texto"}${s.transcript ? "" : " · sin transcripción"}`)) || "No hay nada así.";
      const source = pick(list.map((s) => ({ ...s, name: s.title })), q.title, "título");
      if (!source.transcript) return `«${source.title}» no tiene transcripción.`;
      let text = "";
      try {
        text = fs.readFileSync(absolutePath(app.root, source.transcript), "utf8");
      } catch {
        return `No se encontró la transcripción de «${source.title}».`;
      }
      return answer(source.title, parseSubtitles(text).map((c) => c.text.replace(/\n/g, " ")).join(" ") || text);
    },
    guide: [
      `Guardar un texto en inglés para practicarlo leyendo y escuchando ("kind": ${SOURCE_KINDS.map((k) => `"${k}"`).join(", ")}). Escribe el texto completo, de varias frases:`,
      block("reproductor-action", { action: "add_text", title: "A day in London", kind: "podcast", text: "Full text in English..." }),
      "Quitar uno de la lista, solo si lo pide (los archivos no se borran):",
      block("reproductor-action", { action: "remove_text", title: "título exacto" }),
      "Los audios y videos se añaden desde el Reproductor.",
    ].join("\n"),
    prepare(p) {
      if (p.action === "remove_text") {
        const s = pick(listSources(app.root).map((x) => ({ ...x, name: x.title })), p.title, "título");
        return { title: "Quitar del Reproductor", danger: true, lines: lines(["Título", s.title], ["Tipo", SOURCE_KIND_LABELS[s.kind]]), run: () => void englishPlayerApi(app).en_source_remove(s.id) };
      }
      if (p.action !== "add_text") return unknownAction(p.action);
      const t = objectOf(p.source, p);
      const title = requiredText(t.title, "El texto necesita un título.", 100);
      const text = String(t.text ?? "").trim();
      if (text.length < 20) throw new ApiError("Falta el texto para practicar.");
      const kind = (SOURCE_KINDS as readonly string[]).includes(textOf(t.kind)) ? (textOf(t.kind) as SourceKind) : "podcast";
      return {
        title: "Nuevo texto para practicar",
        lines: lines(["Título", title], ["Tipo", SOURCE_KIND_LABELS[kind]], ["Texto", text]),
        run: () => void englishPlayerApi(app).en_source_paste(kind, title, text),
      };
    },
  };
}
