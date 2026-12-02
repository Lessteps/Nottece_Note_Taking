#!/usr/bin/env node
/**
 * NoteVault — Ruta rápida CLI para IAs (`node tools/ai-plan.mjs <cmd> ...`)
 *
 * Diseñada para que cualquier IA (Antigravity, ChatGPT, Claude, Codex) o script pueda
 * inspeccionar, verificar y modificar temarios de NoteVault en < 150 ms sin parsear
 * JSONs gigantes a mano ni lanzar escaneos lentos de toda la bóveda.
 *
 * Comandos:
 *   list
 *   inspect [--plan <id>] [--area <subplanId>] [--group <groupId>] [--topics] [--format json|md]
 *   verify  [--plan <id>]
 *   apply   [--plan <id>] (--file <patch.json> | --json '<json>' | --stdin) [--dry-run]
 *   sync-review [--plan <id>] --area <subplanId> [--group <groupId>]
 *   sync-master [--plan <id>]
 *   prompt  [--plan <id>] [--area <subplanId>] [--group <groupId>]
 *
 * Opciones globales:
 *   --vault <ruta>   (por defecto env NV_VAULT o C:\Users\less\projects\knowledge-base)
 */

import fs from "node:fs";
import path from "node:path";

const DEFAULT_VAULT = process.env.NV_VAULT || "C:\\Users\\less\\projects\\knowledge-base";

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

const normPath = (raw) =>
  String(raw ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/");

function isValidTopicFolder(raw) {
  const f = normPath(raw);
  if (!f || f.startsWith("/") || /^[A-Za-z]:/.test(f)) return false;
  const parts = f.split("/");
  if (parts.length < 3) return false;
  if (parts.some((p) => !p || p === "." || p === ".." || /[<>:"|?*]/.test(p))) return false;
  if (parts[0].startsWith(".")) return false;
  const last = parts[parts.length - 1];
  if (/^[^\s]+\.(md|json|canvas|ts|tsx|js|py|txt)$/i.test(last) || /\.(md|canvas)$/i.test(last)) return false;
  return true;
}

function slug(raw) {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function makeTopicId(areaId, folder) {
  const base = folder.split("/").pop() ?? folder;
  return `${slug(areaId || "topic")}.${slug(base)}`;
}

function weekRanges(startStr, endStr) {
  const start = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const out = [];
  let cur = start;
  let w = 1;
  while (cur <= end) {
    const wEnd = new Date(Math.min(end.getTime(), cur.getTime() + 6 * 86400000));
    out.push({ week: w, start: cur.toISOString().slice(0, 10), end: wEnd.toISOString().slice(0, 10) });
    cur = new Date(wEnd.getTime() + 86400000);
    w++;
  }
  return out;
}

function rebuildWeeks(plan, sub) {
  const ranges = weekRanges(plan.start, plan.end);
  if (!ranges.length) return sub.weeks || [];
  const prevCap = new Map((sub.weeks || []).map((w) => [w.week, w.capacityMinutes || 0]));
  return ranges.map((r) => {
    const inW = sub.topics.filter(
      (t) => t.route !== "skipped" && Math.max(1, Math.min(ranges.length, Math.round(t.targetWeek) || 1)) === r.week,
    );
    return {
      week: r.week,
      start: r.start,
      end: r.end,
      topics: inW.map((t) => t.folder),
      minutes: inW.reduce((n, t) => n + (Number(t.estMinutes) || 0), 0),
      capacityMinutes: prevCap.get(r.week) ?? 0,
    };
  });
}

function distributeSubplanWeeks(plan, sub, clearPinned = true) {
  const totalWeeks = Math.max(1, weekRanges(plan.start, plan.end).length);
  const fromW = Math.max(1, Math.min(totalWeeks, sub.phase?.fromWeek ?? 1));
  const toW = Math.max(fromW, Math.min(totalWeeks, sub.phase?.toWeek ?? totalWeeks));
  const span = Math.max(1, toW - fromW + 1);
  const groups = [...(sub.groups || [])].sort((a, b) => a.order - b.order);
  const gOrd = new Map(groups.map((g, i) => [g.id, i]));
  const ordered = groups.length
    ? [...sub.topics].sort((a, b) => (gOrd.get(a.group ?? "") ?? 999) - (gOrd.get(b.group ?? "") ?? 999))
    : [...sub.topics];
  const n = ordered.length;
  sub.topics = ordered.map((t, i) => {
    const next = { ...t, targetWeek: n > 0 ? Math.max(fromW, Math.min(toW, fromW + Math.floor((i * span) / n))) : fromW };
    if (clearPinned) delete next.pinned;
    return next;
  });
  sub.weeks = rebuildWeeks(plan, sub);
}

function plansDir(vault) {
  return path.join(vault, ".notevault", "mentor", "plans");
}

function listPlans(vault) {
  const dir = plansDir(vault);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        const p = JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8"));
        return {
          id: p.id,
          name: p.name || p.id,
          archived: Boolean(p.archived),
          start: p.start,
          end: p.end,
          areas: (p.subplans || []).length,
          topics: (p.subplans || []).reduce((n, s) => n + (s.topics || []).length, 0),
          file: path.join(dir, f),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function resolvePlanId(vault, explicitId) {
  if (explicitId) return explicitId;
  const all = listPlans(vault);
  const active = all.find((p) => !p.archived) || all[0];
  if (!active) throw new Error(`No hay planes en ${plansDir(vault)}`);
  return active.id;
}

function loadPlan(vault, planId) {
  const file = path.join(plansDir(vault), `${planId}.json`);
  if (!fs.existsSync(file)) throw new Error(`No existe el plan: ${file}`);
  return { file, plan: JSON.parse(fs.readFileSync(file, "utf-8")) };
}

function savePlanWithBackup(vault, file, plan, beforePlan) {
  const histDir = path.join(vault, ".notevault", "mentor", "_history", plan.id);
  fs.mkdirSync(histDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(histDir, `ai-backup-${stamp}.json`), JSON.stringify(beforePlan, null, 2) + "\n", "utf-8");
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n", "utf-8");
}

function existsOnDisk(vault, folder) {
  return fs.existsSync(path.join(vault, ...normPath(folder).split("/")));
}

function findTopicIndex(topics, query) {
  const q = normPath(query).toLowerCase();
  if (!q) return -1;
  const exact = topics.findIndex((t) => normPath(t.folder).toLowerCase() === q);
  if (exact >= 0) return exact;
  return topics.findIndex((t) => {
    const f = normPath(t.folder).toLowerCase();
    const base = f.split("/").pop() ?? f;
    return base === q || f.includes(q) || String(t.title || "").toLowerCase() === q;
  });
}

function parseScopeReview(markdown, existing) {
  if (!String(markdown || "").trim()) return [];
  const byFolder = new Map();
  const byBase = new Map();
  for (const t of existing) {
    const nf = normPath(t.folder);
    byFolder.set(nf.toLowerCase(), { folder: nf, title: t.title });
    byBase.set((nf.split("/").pop() ?? nf).toLowerCase(), { folder: nf, title: t.title });
  }
  const out = [];
  const seen = new Set();
  const push = (folderRaw, titleRaw) => {
    const folder = normPath(folderRaw);
    if (!isValidTopicFolder(folder)) return;
    const key = folder.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const hit = byFolder.get(key);
    const clean = String(titleRaw || "")
      .replace(/\*\*/g, "")
      .replace(/\[excluido\]/gi, "")
      .replace(/^\s*[-*•]\s+/, "")
      .replace(/^\s*\d+[.)]\s+/, "")
      .replace(/\s*[—–-]\s*$/, "")
      .trim();
    out.push({ folder: hit?.folder ?? folder, title: hit?.title ?? (clean || folder.split("/").pop()) });
  };
  for (const rawLine of String(markdown).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("|") || /^[-*•]\s.*https?:\/\//i.test(line)) continue;
    if (!/^([-*•]|\d+[.)])\s+/.test(line)) continue;
    const bt = [...line.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]).filter(isValidTopicFolder);
    if (bt.length) {
      const folder = bt[0];
      const before = line.slice(0, line.indexOf("`" + folder + "`"));
      const bold = /\*\*([^*]+)\*\*/.exec(before)?.[1];
      push(folder, bold ?? before);
      continue;
    }
    const par = [...line.matchAll(/\(([^()\n]+)\)/g)].map((m) => m[1]).filter(isValidTopicFolder);
    if (par.length) {
      const folder = par[0];
      const before = line.slice(0, line.indexOf("(" + folder + ")"));
      const bold = /\*\*([^*]+)\*\*/.exec(before)?.[1];
      push(folder, bold ?? before);
      continue;
    }
    const wiki = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/.exec(line)?.[1]?.trim();
    if (wiki && byBase.has(wiki.toLowerCase())) {
      const hit = byBase.get(wiki.toLowerCase());
      push(hit.folder, hit.title);
    }
  }
  return out;
}

function applyScopeReviewInPlace(plan, subplanId, groupId, planReview) {
  const sub = plan.subplans.find((s) => s.id === subplanId);
  if (!sub) return { changed: false, added: [], reordered: 0 };
  const inScope = (t) => !groupId || t.group === groupId;
  const scope = sub.topics.filter(inScope);
  const parsed = parseScopeReview(planReview, scope);
  if (!parsed.length) return { changed: false, added: [], reordered: 0 };
  const scopeByKey = new Map(scope.map((t) => [normPath(t.folder).toLowerCase(), t]));
  const allKeys = new Set(plan.subplans.flatMap((s) => s.topics.map((t) => normPath(t.folder).toLowerCase())));
  const today = new Date().toISOString().slice(0, 10);
  const ordered = [];
  const used = new Set();
  const added = [];
  for (const entry of parsed) {
    const k = entry.folder.toLowerCase();
    if (used.has(k)) continue;
    if (scopeByKey.has(k)) {
      used.add(k);
      ordered.push(scopeByKey.get(k));
      continue;
    }
    if (allKeys.has(k)) continue;
    used.add(k);
    ordered.push({
      folder: entry.folder,
      title: entry.title,
      estMinutes: 60,
      targetWeek: ordered.length ? ordered[ordered.length - 1].targetWeek : (sub.phase?.fromWeek ?? 1),
      ...(groupId ? { group: groupId } : sub.groups?.[0]?.id ? { group: sub.groups[0].id } : {}),
      topicId: makeTopicId(sub.areaId ?? sub.id, entry.folder),
      revisionAddedAt: today,
    });
    added.push(entry.folder);
  }
  for (const t of scope) {
    const k = normPath(t.folder).toLowerCase();
    if (!used.has(k)) { used.add(k); ordered.push(t); }
  }
  const weeks = scope.map((t) => t.targetWeek).sort((a, b) => a - b);
  const finalized = ordered.map((t, i) => {
    const tw = weeks[i] ?? weeks[weeks.length - 1] ?? t.targetWeek;
    const next = { ...t, targetWeek: tw };
    if (next.pinned && tw !== t.targetWeek) delete next.pinned;
    return next;
  });
  let nextTopics;
  if (!groupId) {
    nextTopics = finalized;
  } else {
    const firstIdx = sub.topics.findIndex(inScope);
    const others = sub.topics.filter((t) => !inScope(t));
    const beforeCount = firstIdx < 0 ? others.length : sub.topics.slice(0, firstIdx).filter((t) => !inScope(t)).length;
    nextTopics = [...others.slice(0, beforeCount), ...finalized, ...others.slice(beforeCount)];
  }
  const same = nextTopics.length === sub.topics.length && nextTopics.every((t, i) => t.folder === sub.topics[i].folder && t.targetWeek === sub.topics[i].targetWeek);
  if (same) return { changed: false, added: [], reordered: 0 };
  const oldIdx = new Map(scope.map((t, i) => [t.folder, i]));
  let reordered = 0;
  finalized.forEach((t, i) => { if (oldIdx.has(t.folder) && oldIdx.get(t.folder) !== i) reordered++; });
  sub.topics = nextTopics;
  sub.weeks = rebuildWeeks(plan, sub);
  return { changed: true, added, reordered };
}

function verifyPlan(vault, plan) {
  const issues = [];
  const seen = new Map();
  let totalTopics = 0;
  let uncreated = 0;
  if ((plan.rationale || "").length > 600) {
    issues.push({ severity: "warn", code: "rationale-too-long", message: `rationale tiene ${plan.rationale.length} chars (max 600).` });
  }
  for (const sub of plan.subplans) {
    const gids = new Set((sub.groups || []).map((g) => g.id));
    const gOrder = new Map([...(sub.groups || [])].sort((a, b) => a.order - b.order).map((g, i) => [g.id, i]));
    let maxGi = -1;
    let groupBroken = 0;
    let weekInv = 0;
    let prevW = -1;
    for (const t of sub.topics) {
      totalTopics++;
      const k = normPath(t.folder).toLowerCase();
      if (seen.has(k)) issues.push({ severity: "error", code: "duplicate-topic", subplanId: sub.id, message: `Duplicado: ${t.folder}` });
      else seen.set(k, sub.id);
      if (!isValidTopicFolder(t.folder)) issues.push({ severity: "error", code: "invalid-folder", subplanId: sub.id, message: `Ruta inválida: ${t.folder}` });
      if (gids.size && t.group && !gids.has(t.group)) issues.push({ severity: "error", code: "invalid-group", subplanId: sub.id, message: `Grupo inválido «${t.group}» en ${t.folder}` });
      if (gOrder.size && t.group && gOrder.has(t.group)) {
        const gi = gOrder.get(t.group);
        if (gi < maxGi) groupBroken++;
        else maxGi = gi;
      }
      if (t.route !== "skipped") {
        if (prevW >= 0 && t.targetWeek < prevW) weekInv++;
        prevW = t.targetWeek;
      }
      if (!existsOnDisk(vault, t.folder)) uncreated++;
    }
    if (groupBroken) issues.push({ severity: "error", code: "group-order-broken", subplanId: sub.id, message: `${sub.area}: ${groupBroken} temas fuera del bloque de su grupo.` });
    if (weekInv) issues.push({ severity: "warn", code: "week-inversions", subplanId: sub.id, message: `${sub.area}: ${weekInv} inversiones de semana.` });
  }
  return { ok: !issues.some((i) => i.severity === "error"), planId: plan.id, totalTopics, uncreated, issues };
}

/**
 * Actualiza `00 Master syllabus.json` y `.md` en < 100 ms reutilizando el estado de disco
 * (theory/map/practice/exercises) ya cacheado en `00 Master syllabus.json` y refrescando
 * las rutas/orden exactos del plan activo.
 */
function fastSyncMasterSyllabus(vault, plan) {
  if (plan.archived || plan.proposed) return { skipped: true, reason: "Plan archivado o propuesta." };
  const spaces = [...new Set(plan.subplans.flatMap((s) => s.topics.map((t) => normPath(t.folder).split("/")[0])).filter(Boolean))];
  const updated = [];
  for (const space of spaces) {
    const jsonPath = path.join(vault, space, "00 Master syllabus.json");
    const mdPath = path.join(vault, space, "00 Master syllabus.md");
    const existing = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, "utf-8")) : null;
    const stateMap = new Map();
    if (existing) {
      for (const r of existing.routes || []) {
        for (const a of r.areas || []) {
          for (const g of a.subjects || []) {
            for (const t of g.topics || []) stateMap.set(t.folder, { theory: t.theory, map: t.map, practice: t.practice, exercises: t.exercises });
          }
        }
      }
      for (const lib of existing.library || []) {
        for (const t of lib.topics || []) stateMap.set(t.folder, { theory: t.theory, map: t.map, practice: t.practice, exercises: t.exercises });
      }
    }
    const numOf = (f) => /^(\d+(?:\.\d+)*)\s/.exec(f.split("/").pop() || "")?.[1] || "";
    const hours = (m) => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} h` : `${m} min`);
    const flag = (s) => `${s.theory ? "T" : "·"}${s.map ? "M" : "·"}${s.practice ? "P" : "·"} E${s.exercises}`;
    const stateOf = (folder) => {
      if (stateMap.has(folder)) return stateMap.get(folder);
      const abs = path.join(vault, ...folder.split("/"));
      const name = folder.split("/").pop();
      return {
        theory: fs.existsSync(path.join(abs, `${name}.md`)),
        map: fs.existsSync(path.join(abs, `${name} — mapa.canvas`)),
        practice: fs.existsSync(path.join(abs, `${name}.practica.md`)),
        exercises: 0,
      };
    };

    const inPlan = new Set();
    const areas = plan.subplans
      .map((s) => {
        const live = s.topics.filter((t) => t.route !== "skipped" && normPath(t.folder).startsWith(`${space}/`));
        const gDefs = [...(s.groups || [])].sort((a, b) => a.order - b.order);
        const ids = gDefs.map((g) => g.id);
        const subjectOf = (t) => (t.group && ids.includes(t.group) ? t.group : ids[0] || "core");
        const subjects = (gDefs.length ? gDefs : [{ id: "core", title: s.area, kind: "knowledge" }])
          .map((g) => {
            const mine = live.filter((t) => subjectOf(t) === g.id);
            mine.forEach((t) => inPlan.add(t.folder));
            return {
              id: g.id,
              title: g.title,
              kind: g.kind || "knowledge",
              minutes: mine.reduce((n, t) => n + (Number(t.estMinutes) || 0), 0),
              topics: mine.map((t) => ({
                number: numOf(t.folder),
                folder: t.folder,
                title: t.title,
                parent: null,
                estMinutes: t.estMinutes,
                targetWeek: t.targetWeek,
                ...(t.route ? { route: t.route } : {}),
                done: Boolean(t.completedAt),
                ...stateOf(t.folder),
              })),
            };
          })
          .filter((g) => g.topics.length);
        return { id: s.id, area: s.area, objective: s.objective || "", subjects };
      })
      .filter((a) => a.subjects.length);

    const route = {
      planId: plan.id,
      name: plan.name || plan.id,
      start: plan.start,
      end: plan.end,
      hoursPerWeek: plan.hoursPerWeek ?? null,
      areas,
    };

    const nextJson = existing
      ? {
          ...existing,
          routes: [route, ...(existing.routes || []).filter((r) => r.planId !== plan.id)],
          summary: { ...(existing.summary || {}), topicsInPlans: inPlan.size },
        }
      : {
          version: 1,
          space,
          summary: { topics: inPlan.size, withTheory: 0, withMap: 0, withPractice: 0, withExercises: 0, exercises: 0, plans: 1, topicsInPlans: inPlan.size, notInAnyPlan: 0 },
          indexFiles: [],
          routes: [route],
          library: [],
        };

    const lines = [
      "---",
      `title: Master syllabus — ${space}`,
      "generated_by: note-vault-ai-plan",
      "---",
      "",
      `# Master syllabus — ${space}`,
      "",
      `## Route: ${route.name} (\`${route.planId}\`, ${route.start} → ${route.end})`,
      "",
    ];
    for (const a of route.areas) {
      lines.push(`### ${a.area}`, "");
      for (const g of a.subjects) {
        lines.push(`#### Subject: ${g.title} (${g.kind}) · ${g.topics.length} topics · ${hours(g.minutes)}`, "");
        for (const t of g.topics) {
          lines.push(`- [[${t.folder.split("/").pop()}]] — w${t.targetWeek} · ${flag(t)}`);
        }
        lines.push("");
      }
    }

    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify(nextJson, null, 2) + "\n", "utf-8");
    fs.writeFileSync(mdPath, lines.join("\n"), "utf-8");
    updated.push({ space, topicsInPlan: inPlan.size });
  }
  return { updated };
}

function applyPatch(vault, plan, patch) {
  const ops = Array.isArray(patch?.ops) ? patch.ops : [];
  const today = new Date().toISOString().slice(0, 10);
  const warnings = [];
  const added = [];
  const removed = [];
  const moved = [];
  let appliedCount = 0;
  const touched = new Set();

  const findSub = (id) => plan.subplans.find((s) => s.id === id || s.areaId === id);
  const hasFolder = (folder) => {
    const k = normPath(folder).toLowerCase();
    return plan.subplans.some((s) => s.topics.some((t) => normPath(t.folder).toLowerCase() === k));
  };

  for (const op of ops) {
    if (!op || typeof op !== "object") continue;
    if (op.op === "add") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`add: subplan inexistente ${op.subplanId}`); continue; }
      const folder = normPath(op.folder);
      if (!isValidTopicFolder(folder)) { warnings.push(`add: ruta inválida ${op.folder}`); continue; }
      if (hasFolder(folder)) { warnings.push(`add: ya existe ${folder}`); continue; }
      const groupId = op.groupId?.trim() || sub.groups?.[0]?.id;
      const title = op.title?.trim() || folder.split("/").pop();
      const fresh = {
        folder,
        title,
        estMinutes: Number(op.estMinutes) > 0 ? Math.round(Number(op.estMinutes)) : 60,
        targetWeek: sub.phase?.fromWeek ?? 1,
        ...(groupId ? { group: groupId } : {}),
        topicId: makeTopicId(sub.areaId ?? sub.id, folder),
        revisionAddedAt: today,
      };
      let idx = -1;
      if (op.after) { const a = findTopicIndex(sub.topics, op.after); if (a >= 0) { idx = a + 1; fresh.targetWeek = sub.topics[a].targetWeek; } }
      else if (op.before) { const b = findTopicIndex(sub.topics, op.before); if (b >= 0) { idx = b; fresh.targetWeek = sub.topics[b].targetWeek; } }
      else if (op.atStart) { idx = Math.max(0, groupId ? sub.topics.findIndex((t) => t.group === groupId) : 0); }
      if (idx < 0) {
        let last = -1;
        sub.topics.forEach((t, i) => { if (!groupId || t.group === groupId) last = i; });
        idx = last >= 0 ? last + 1 : sub.topics.length;
      }
      sub.topics.splice(idx, 0, fresh);
      added.push(folder);
      touched.add(sub.id);
      appliedCount++;
    } else if (op.op === "move") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`move: subplan inexistente ${op.subplanId}`); continue; }
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0) { warnings.push(`move: tema no encontrado ${op.folder}`); continue; }
      const [item] = sub.topics.splice(idx, 1);
      if (op.toGroup) item.group = op.toGroup;
      let target = sub.topics.length;
      if (op.after) { const a = findTopicIndex(sub.topics, op.after); if (a >= 0) { target = a + 1; item.targetWeek = sub.topics[a].targetWeek; } }
      else if (op.before) { const b = findTopicIndex(sub.topics, op.before); if (b >= 0) { target = b; item.targetWeek = sub.topics[b].targetWeek; } }
      else if (op.atStart) { target = Math.max(0, item.group ? sub.topics.findIndex((t) => t.group === item.group) : 0); }
      sub.topics.splice(target, 0, item);
      moved.push(item.folder);
      touched.add(sub.id);
      appliedCount++;
    } else if (op.op === "reorder") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`reorder: subplan inexistente ${op.subplanId}`); continue; }
      const inScope = (t) => !op.groupId || t.group === op.groupId;
      const scope = sub.topics.filter(inScope);
      const byK = new Map(scope.map((t) => [normPath(t.folder).toLowerCase(), t]));
      const ordered = [];
      const used = new Set();
      for (const f of op.folders || []) {
        const k = normPath(f).toLowerCase();
        if (byK.has(k) && !used.has(k)) { used.add(k); ordered.push(byK.get(k)); }
      }
      for (const t of scope) { const k = normPath(t.folder).toLowerCase(); if (!used.has(k)) { used.add(k); ordered.push(t); } }
      const weeks = scope.map((t) => t.targetWeek).sort((a, b) => a - b);
      const fin = ordered.map((t, i) => ({ ...t, targetWeek: weeks[i] ?? weeks[weeks.length - 1] ?? t.targetWeek }));
      if (!op.groupId) sub.topics = fin;
      else {
        const firstIdx = sub.topics.findIndex(inScope);
        const others = sub.topics.filter((t) => !inScope(t));
        const beforeCount = firstIdx < 0 ? others.length : sub.topics.slice(0, firstIdx).filter((t) => !inScope(t)).length;
        sub.topics = [...others.slice(0, beforeCount), ...fin, ...others.slice(beforeCount)];
      }
      touched.add(sub.id);
      appliedCount++;
    } else if (op.op === "remove") {
      const sub = findSub(op.subplanId);
      if (!sub) continue;
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0) { warnings.push(`remove: no encontrado ${op.folder}`); continue; }
      const [del] = sub.topics.splice(idx, 1);
      removed.push(del.folder);
      touched.add(sub.id);
      appliedCount++;
    } else if (op.op === "setRoute") {
      const sub = findSub(op.subplanId);
      if (!sub) continue;
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0) continue;
      if (op.route === "core") delete sub.topics[idx].route;
      else sub.topics[idx].route = op.route;
      touched.add(sub.id);
      appliedCount++;
    } else if (op.op === "rename") {
      const sub = findSub(op.subplanId);
      if (!sub) continue;
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0 || !op.title?.trim()) continue;
      sub.topics[idx].title = op.title.trim();
      touched.add(sub.id);
      appliedCount++;
    } else if (op.op === "redistributeWeeks") {
      const targets = op.subplanId ? plan.subplans.filter((s) => s.id === op.subplanId || s.areaId === op.subplanId) : plan.subplans;
      for (const s of targets) {
        distributeSubplanWeeks(plan, s, op.clearPinned !== false);
        touched.add(s.id);
      }
      appliedCount++;
    } else if (op.op === "applyScopeReview") {
      const r = applyScopeReviewInPlace(plan, op.subplanId, op.groupId, op.planReview);
      if (r.changed) { added.push(...r.added); touched.add(op.subplanId); appliedCount++; }
    }
  }
  for (const s of plan.subplans) {
    if (touched.has(s.id)) s.weeks = rebuildWeeks(plan, s);
  }
  if (appliedCount > 0) plan.updatedAt = new Date().toISOString();
  return { changed: appliedCount > 0, appliedCount, added, removed, moved, warnings, verification: verifyPlan(vault, plan) };
}

async function main() {
  const t0 = Date.now();
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || "help";
  const vault = path.resolve(args.vault || DEFAULT_VAULT);

  if (cmd === "list") {
    console.log(JSON.stringify({ vault, ms: Date.now() - t0, plans: listPlans(vault) }, null, 2));
    return;
  }

  if (cmd === "inspect") {
    const planId = resolvePlanId(vault, args.plan);
    const { plan } = loadPlan(vault, planId);
    const subs = args.area ? plan.subplans.filter((s) => s.id === args.area || s.areaId === args.area) : plan.subplans;
    const includeTopics = Boolean(args.topics || args.area || args.group);
    const brief = {
      planId: plan.id,
      name: plan.name,
      start: plan.start,
      end: plan.end,
      totalTopics: plan.subplans.reduce((n, s) => n + s.topics.length, 0),
      areas: subs.map((s) => {
        const defs = [...(s.groups || [])].sort((a, b) => a.order - b.order);
        const groups = (defs.length ? defs : [{ id: "core", title: s.area, kind: "knowledge", order: 100 }])
          .filter((g) => !args.group || g.id === args.group)
          .map((g) => {
            const items = s.topics.filter((t) => (!defs.length ? true : (t.group ?? defs[0].id) === g.id));
            return {
              id: g.id,
              title: g.title,
              kind: g.kind,
              count: items.length,
              weeks: items.length ? [Math.min(...items.map((t) => t.targetWeek)), Math.max(...items.map((t) => t.targetWeek))] : null,
              ...(includeTopics
                ? {
                    topics: items.map((t, i) => ({
                      i: i + 1,
                      w: t.targetWeek,
                      folder: t.folder,
                      title: t.title,
                      exists: existsOnDisk(vault, t.folder),
                      ...(t.route ? { route: t.route } : {}),
                    })),
                  }
                : {}),
            };
          });
        return { id: s.id, area: s.area, phase: s.phase, total: s.topics.length, groups };
      }),
      ms: Date.now() - t0,
    };
    if (args.format === "md") {
      const lines = [`# ${brief.name || brief.planId} (${brief.totalTopics} temas · ${brief.start} → ${brief.end})`, ""];
      for (const a of brief.areas) {
        lines.push(`## ${a.area} (\`${a.id}\`, ${a.total} temas)`);
        for (const g of a.groups) {
          lines.push(`### ${g.title} (\`${g.id}\`, ${g.count} temas, w${g.weeks ? `${g.weeks[0]}..${g.weeks[1]}` : "-"})`);
          for (const t of g.topics || []) lines.push(`- ${t.i}. [w${t.w}${t.exists ? "" : " · sin crear"}] **${t.title}** — \`${t.folder}\``);
        }
        lines.push("");
      }
      console.log(lines.join("\n"));
    } else {
      console.log(JSON.stringify(brief, null, 2));
    }
    return;
  }

  if (cmd === "verify") {
    const planId = resolvePlanId(vault, args.plan);
    const { plan } = loadPlan(vault, planId);
    const v = verifyPlan(vault, plan);
    console.log(JSON.stringify({ ...v, ms: Date.now() - t0 }, null, 2));
    process.exitCode = v.ok ? 0 : 1;
    return;
  }

  if (cmd === "apply") {
    const planId = resolvePlanId(vault, args.plan);
    const { file, plan } = loadPlan(vault, planId);
    const before = JSON.parse(JSON.stringify(plan));
    let raw;
    if (args.file) raw = fs.readFileSync(args.file, "utf-8");
    else if (args.json) raw = args.json;
    else raw = fs.readFileSync(0, "utf-8");
    const patch = JSON.parse(raw);
    const result = applyPatch(vault, plan, patch);
    let master = null;
    if (result.changed && !args["dry-run"]) {
      savePlanWithBackup(vault, file, plan, before);
      master = fastSyncMasterSyllabus(vault, plan);
    }
    console.log(JSON.stringify({ dryRun: Boolean(args["dry-run"]), ...result, master, ms: Date.now() - t0 }, null, 2));
    process.exitCode = result.verification.ok ? 0 : 1;
    return;
  }

  if (cmd === "sync-review") {
    const planId = resolvePlanId(vault, args.plan);
    if (!args.area) throw new Error("Falta --area <subplanId>");
    const { file, plan } = loadPlan(vault, planId);
    const before = JSON.parse(JSON.stringify(plan));
    const key = Buffer.from(`${args.area}\0${args.group || ""}`).toString("base64url");
    const srFile = path.join(vault, ".notevault", "mentor", "scope-reviews", planId, `${key}.json`);
    if (!fs.existsSync(srFile)) throw new Error(`No existe scope-review: ${srFile}`);
    const sr = JSON.parse(fs.readFileSync(srFile, "utf-8"));
    const res = applyScopeReviewInPlace(plan, args.area, args.group, sr.planReview || "");
    let master = null;
    if (res.changed) {
      plan.updatedAt = new Date().toISOString();
      savePlanWithBackup(vault, file, plan, before);
      master = fastSyncMasterSyllabus(vault, plan);
    }
    console.log(JSON.stringify({ ...res, master, verification: verifyPlan(vault, plan), ms: Date.now() - t0 }, null, 2));
    return;
  }

  if (cmd === "sync-master") {
    const planId = resolvePlanId(vault, args.plan);
    const { plan } = loadPlan(vault, planId);
    console.log(JSON.stringify({ ...fastSyncMasterSyllabus(vault, plan), ms: Date.now() - t0 }, null, 2));
    return;
  }

  if (cmd === "prompt") {
    const planId = resolvePlanId(vault, args.plan);
    const { plan } = loadPlan(vault, planId);
    console.log([
      `# Ruta rápida IA — NoteVault (${plan.name || planId})`,
      `Plan: ${planId}${args.area ? ` · Área: ${args.area}` : ""}${args.group ? ` · Grupo: ${args.group}` : ""}`,
      `Guía completa en la bóveda: ${path.join(vault, ".notevault", "mentor", "AI_PLAN_ROUTE.md")}`,
      "",
      "Comandos (< 150 ms):",
      `  node tools/ai-plan.mjs inspect --plan ${planId}${args.area ? ` --area ${args.area}` : ""}${args.group ? ` --group ${args.group}` : ""} --format md`,
      `  node tools/ai-plan.mjs verify --plan ${planId}`,
      `  node tools/ai-plan.mjs apply --plan ${planId} --file patch.json`,
    ].join("\n"));
    return;
  }

  console.log("Uso: node tools/ai-plan.mjs <list|inspect|verify|apply|sync-review|sync-master|prompt> [--vault <ruta>] [--plan <id>]");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
