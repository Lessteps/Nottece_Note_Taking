// What the person writes in Settings > Instructions has to reach the AI, in every subject.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../appConfig.js", () => ({ AppConfig: { get_ai_config: () => ({ provider: "openai", api_key: "k", model: "m" }), get_conversations_dir: () => "/tmp/x" } }));
import { ensureDefaultSkills } from "../../core/defaultSkills.js";
import { buildReevaluationMessages } from "../../core/practice/practicePlan.js";
import { buildTopicSession, type TheoryNoteContext } from "../../core/practice/sessionBuilder.js";
import { ownInstructions, practiceGuidance, readSkillTemplates } from "../../core/practice/skillTemplates.js";
import { AppState } from "../appState.js";
import { theoryMessagesFor } from "./studySpace.js";

let dir: string;
const SUBJECTS = [["mathematics", "Mate", "solve"], ["programming", "Prog", "implement"], ["english", "Ing", "gr_cloze"]] as const;
const put = (rel: string, text: string) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_reach_")); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe.each(SUBJECTS)("%s", (subject, space, skill) => {
  beforeEach(() => {
    fs.mkdirSync(path.join(dir, space));
    ensureDefaultSkills(dir, space, [], subject);
    const practica = path.join(dir, space, "_skills", "practica_skill.md");
    fs.appendFileSync(practica, "\nPRACTICA_AL_FINAL\n");
    put(`${space}/_skills/ejercicios_skill.md`, "DE_EJERCICIOS");
    put(`.notevault/skills/${space}/Mis reglas.md`, "PROPIA");
  });

  it("theory follows the person's own instructions", () => {
    expect(theoryMessagesFor(new AppState(dir), space, space, "A", "T", [])[0]!.content).toContain("PROPIA");
  });

  it("the practice plan follows the practice ones, to the last line, and the own ones", () => {
    const text = JSON.stringify(buildReevaluationMessages({
      subject, title: "T", topicType: "mixed", catalog: [], theory: [], guidance: practiceGuidance(dir, `${space}/A/T`), ...(subject === "english" ? { branch: "grammar" as const } : {}),
    }));
    for (const mark of ["PRACTICA_AL_FINAL", "DE_EJERCICIOS", "PROPIA"]) expect(text).toContain(mark);
  });

  it("the exercises follow them too, and they are not taken for theory", async () => {
    let sent: Array<{ role: string; content: string }> = [];
    const theory: TheoryNoteContext[] = [{ rel: "a", title: "T", content: "LO_ENSEÑADO" }];
    await buildTopicSession(
      { type: "topic", subject, title: "T", skills: [skill], mastery: { min_per_skill: 4, target_difficulty: 3, exam: "optional" }, folder: `${space}/A/T` } as never,
      `${space}/A/T`,
      { skill, difficulty: 1, quantity: "3-5", assistance: "no_help", guidance: practiceGuidance(dir, `${space}/A/T`) },
      [], theory, { generateExercises: async (m) => { sent = m as typeof sent; return []; } },
    );
    for (const mark of ["PRACTICA_AL_FINAL", "DE_EJERCICIOS", "PROPIA"]) {
      expect(sent[0]!.content).toContain(mark);
      expect(sent[1]!.content).not.toContain(mark);
    }
    expect(sent[1]!.content).toContain("LO_ENSEÑADO");
  });
});

it("without any instruction nothing is added", () => {
  fs.mkdirSync(path.join(dir, "Mate"));
  expect(ownInstructions(dir, "Mate")).toBe("");
  expect(practiceGuidance(dir, "Mate/A/T")).toBe("");
});

it("the instructions of the subject win over those of the whole vault", () => {
  put("_skills/practica_skill.md", "GENERAL");
  put("Mate/_skills/practica_skill.md", "DE_LA_MATERIA");
  expect(readSkillTemplates(dir, "Mate").find((s) => s.title === "practica_skill")!.content).toBe("DE_LA_MATERIA");
  expect(practiceGuidance(dir, "Mate")).not.toContain("GENERAL");
});
