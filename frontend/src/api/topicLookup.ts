// Progreso de temas de estudio por carpeta, para los `topic_links` de las submetas.
//
// Misma fuente que `study_topic_dashboard` (manifiestos de las notas ya leídas +
// ejercicios + intentos + examen), pero perezoso y pre-indexado por carpeta para
// evitar bloqueos O(N*M) cuando una meta vincula cientos de temas de Mentor.

import { loadExamRecordForTopic } from "../core/practice/exams.js";
import { loadAllAttempts } from "../core/practice/ledger.js";
import { computeTopicProgress, manifestsFromNotes, type TopicManifest, type TopicProgress } from "../core/practice/topic.js";
import type { TopicLookup } from "../core/practice/topicLinks.js";
import type { AppState } from "./appState.js";
import { vaultScan } from "./vaultScan.js";

const TTL_MS = 60_000;

interface Built {
  at: number;
  root: string;
  manifests: Map<string, TopicManifest>;
  exercisesByDir: Map<string, any[]>;
  progress: Map<string, TopicProgress | null>;
  attempts: Record<string, any> | null;
}

let built: Built | null = null;

export function invalidateTopicLookup(): void {
  built = null;
}

function indexExercises(exercises: any[], manifests: Map<string, TopicManifest>): Map<string, any[]> {
  const byDir = new Map<string, any[]>();
  for (const ex of exercises) {
    const raw = String(ex.rel || ex.path || "").replace(/\\/g, "/");
    let slash = raw.lastIndexOf("/");
    while (slash > 0) {
      const prefix = raw.slice(0, slash);
      if (manifests.has(prefix)) {
        const list = byDir.get(prefix);
        if (list) list.push(ex);
        else byDir.set(prefix, [ex]);
      }
      slash = raw.lastIndexOf("/", slash - 1);
    }
  }
  return byDir;
}

function fresh(app: AppState): Built {
  if (built && built.root === app.root && Date.now() - built.at < TTL_MS) return built;
  const scan = vaultScan(app);
  const manifests = new Map<string, TopicManifest>();
  for (const found of manifestsFromNotes(scan.notes)) {
    const folder = app.rel(found.topicFolder).replace(/\\/g, "/");
    if (!manifests.has(folder)) {
      manifests.set(folder, { ...found.manifest, path: app.rel(found.manifestPath), folder });
    }
  }
  const exercisesByDir = indexExercises(scan.exercises, manifests);
  built = {
    at: Date.now(),
    root: app.root,
    manifests,
    exercisesByDir,
    progress: new Map(),
    attempts: null,
  };
  return built;
}

export function topicLookupFor(app: AppState): TopicLookup {
  return (folder: string): TopicProgress | null => {
    const b = fresh(app);
    const key = folder.replace(/\\/g, "/");
    if (b.progress.has(key)) return b.progress.get(key)!;
    const manifest = b.manifests.get(key);
    let result: TopicProgress | null = null;
    if (manifest) {
      b.attempts ??= loadAllAttempts(app.root);
      const exercises = b.exercisesByDir.get(key) ?? [];
      try {
        result = computeTopicProgress(manifest, exercises, b.attempts, loadExamRecordForTopic(app.root, manifest), 0);
      } catch {
        result = null;
      }
    }
    b.progress.set(key, result);
    return result;
  };
}
