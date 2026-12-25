// The Mentor and Notes packages use the files of the app instead of carrying copies of them: there must be only one of
// their caches, locks and error classes. The app publishes those files and the package reads them from there.
// A package is pinned by hash to the build of the app it was made with, so both sides always match.
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript";

const HOST = 'globalThis[Symbol.for("notevault.core")]';
const APP_ENTRY = "electron/main.ts";
const PACKAGE_ENTRIES = ["src/api/mentorProvider.ts", "src/api/notesProvider.ts"];
const VIRTUAL = "virtual:module-host";
/** Each optional module travels in its own package: what only they reach is not in the app. */
const optionalProviders = ["exercise", "finance", "nutrition", "goals", "habits", "projects", "tasks", "notes", "player", "web", "mentor"].map((id) => `src/api/${id}Provider.ts`);
const key = (file) => relative(process.cwd(), file).replaceAll("\\", "/");

function resolveSource(from, specifier) {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(from), specifier).replace(/\.js$/, "");
  const file = [`${base}.ts`, `${base}.tsx`, resolve(base, "index.ts"), base].find((candidate) => /\.\w+$/.test(candidate) && existsSync(candidate));
  return file ? key(file) : null;
}

/** The names of the values a file exports. */
function exportsOf(file) {
  const names = [];
  for (const node of ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true).statements) {
    if (ts.isExportAssignment(node)) names.push("default");
    else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
      if (!node.exportClause) names.push(...exportsOf(resolveSource(file, node.moduleSpecifier.text)));
      else if (ts.isNamedExports(node.exportClause)) names.push(...node.exportClause.elements.filter((e) => !e.isTypeOnly).map((e) => e.name.text));
      else names.push(node.exportClause.name.text);
    } else if (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) && !ts.isInterfaceDeclaration(node) && !ts.isTypeAliasDeclaration(node)) {
      if (ts.isVariableStatement(node)) names.push(...node.declarationList.declarations.map((d) => d.name.getText()));
      else names.push(node.name.text);
    }
  }
  return names;
}

/** What a file imports from other files of the project: `{ file, names }`, where names is null for a whole module. */
function importsOf(file) {
  if (!/\.tsx?$/.test(file)) return [];
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const found = [];
  const add = (specifier, names) => {
    const target = resolveSource(file, specifier);
    if (target) found.push({ file: target, names });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      const { name, namedBindings } = node.importClause ?? {};
      const names = name ? ["default"] : [];
      if (namedBindings && ts.isNamedImports(namedBindings)) names.push(...namedBindings.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text));
      const whole = namedBindings && ts.isNamespaceImport(namedBindings);
      if (whole || names.length || !node.importClause) add(node.moduleSpecifier.text, whole ? null : names);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      const named = node.exportClause && ts.isNamedExports(node.exportClause);
      add(node.moduleSpecifier.text, named ? node.exportClause.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text) : null);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0])) {
      add(node.arguments[0].text, null);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function reach(entry, skip, graph) {
  const seen = new Set();
  const pending = [entry];
  while (pending.length) {
    const file = pending.pop();
    if (seen.has(file) || skip.has(file)) continue;
    seen.add(file);
    if (!graph.has(file)) graph.set(file, importsOf(file));
    pending.push(...graph.get(file).map((i) => i.file));
  }
  return seen;
}

let hosted;
/** The files of the app that the packages import, with the names they use from each. */
export function hostedFiles() {
  if (hosted) return hosted;
  const graph = new Map();
  const app = reach(APP_ENTRY, new Set(optionalProviders), graph);
  hosted = new Map();
  for (const file of PACKAGE_ENTRIES.flatMap((entry) => [...reach(entry, app, graph)])) {
    for (const { file: target, names } of graph.get(file)) {
      if (!app.has(target)) continue;
      const known = hosted.get(target) ?? new Set();
      for (const name of names ?? exportsOf(target)) known.add(name);
      hosted.set(target, known);
    }
  }
  for (const [file, names] of hosted) {
    // The package reads each value once, when it is loaded.
    const live = [...readFileSync(file, "utf8").matchAll(/^export (?:let|var) (\w+)/gm)].find(([, name]) => names.has(name));
    if (live) throw new Error(`${file} cambia ${live[1]} mientras la app corre: el paquete no lo vería.`);
  }
  return hosted;
}

/** Vite plugin of the app: publishes the files. */
export const publishHost = () => ({
  name: "publish-module-host",
  enforce: "pre",
  resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
  load(id) {
    if (id !== `\0${VIRTUAL}`) return null;
    const files = [...hostedFiles().keys()];
    return [
      ...files.map((file, i) => `import * as m${i} from ${JSON.stringify(resolve(file))};`),
      `${HOST} = { ${files.map((file, i) => `${JSON.stringify(file)}: m${i}`).join(", ")} };`,
    ].join("\n");
  },
  // Last import of the entry: the app keeps loading its files in its own order.
  transform: (code, id) => (key(id) === APP_ENTRY ? { code: `${code}\nimport "${VIRTUAL}";\n`, map: null } : null),
});

/** Vite plugin of the package: takes them from the app. */
export const useHost = () => ({
  name: "use-module-host",
  enforce: "pre",
  resolveId(id, importer) {
    const file = importer && !importer.startsWith("\0") ? resolveSource(importer, id) : null;
    return file && hostedFiles().has(file) ? `\0host:${file}` : null;
  },
  load(id) {
    if (!id.startsWith("\0host:")) return null;
    const file = id.slice("\0host:".length);
    const names = [...hostedFiles().get(file)];
    return names.map((name, i) => `const v${i} = ${HOST}[${JSON.stringify(file)}][${JSON.stringify(name)}];\nexport { v${i} as ${name} };`).join("\n") || "export {};";
  },
});
