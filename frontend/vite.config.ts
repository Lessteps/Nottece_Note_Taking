import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import electron from "vite-plugin-electron/simple";
import { join, resolve } from "node:path";
import { publishHost } from "./tools/module-host.mjs";

// Chromium/Electron supports woff2 natively; strip legacy woff/ttf fallbacks from KaTeX CSS (~800 kB saved).
function stripLegacyKatexFonts(): Plugin {
  return {
    name: "strip-legacy-katex-fonts",
    enforce: "pre",
    transform(code, id) {
      if (!/katex(\.min)?\.css($|\?)/.test(id)) return null;
      const next = code
        .replace(/,url\(fonts\/[^)]+\.woff\)\s*format\("woff"\)/g, "")
        .replace(/,url\(fonts\/[^)]+\.ttf\)\s*format\("truetype"\)/g, "");
      return next === code ? null : { code: next, map: null };
    },
  };
}

// The built files are loaded from disk by pywebview or electron, so every
// asset path must be relative.
// La hora de la compilación, visible en la barra de estado: así se ve de un vistazo si la ventana abierta es la versión recién compilada.
const BUILD_STAMP = new Date().toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

const delivery = process.env.NV_DELIVERY_ROOT;
const sidecar = resolve("src/api/noBundledExercise.ts");

export default defineConfig({
  base: "./",
  define: { __BUILD_STAMP__: JSON.stringify(BUILD_STAMP) },
  plugins: [
    react(),
    tailwindcss(),
    stripLegacyKatexFonts(),
    electron({
      main: {
        // The second one is the process of the voice dictation.
        entry: ["electron/main.ts", "electron/dictationWorker.ts"],
        vite: delivery ? {
          plugins: [publishHost()],
          resolve: { alias: [
            { find: "./exerciseProvider.js", replacement: sidecar },
            { find: "./financeProvider.js", replacement: resolve("src/api/noBundledFinance.ts") },
            { find: "./nutritionProvider.js", replacement: resolve("src/api/noBundledNutrition.ts") },
            { find: "./goalsProvider.js", replacement: resolve("src/api/noBundledGoals.ts") },
            { find: "./habitsProvider.js", replacement: resolve("src/api/noBundledHabits.ts") },
            { find: "./mentorProvider.js", replacement: resolve("src/api/noBundledMentor.ts") },
            { find: "./projectsProvider.js", replacement: resolve("src/api/noBundledProjects.ts") },
            { find: "./tasksProvider.js", replacement: resolve("src/api/noBundledTasks.ts") },
            { find: "./notesProvider.js", replacement: resolve("src/api/noBundledNotes.ts") },
            { find: "./playerProvider.js", replacement: resolve("src/api/noBundledPlayer.ts") },
            { find: "./webProvider.js", replacement: resolve("src/api/noBundledWeb.ts") },
          ] },
          build: { outDir: join(delivery, "dist-electron"), minify: true },
        } : { build: { minify: true } },
      },
      preload: {
        input: "electron/preload.ts",
        vite: delivery ? { build: { outDir: join(delivery, "dist-electron"), minify: true } } : { build: { minify: true } },
      },
    }),
  ],
  build: {
    outDir: delivery ? join(delivery, "dist") : "dist",
    manifest: Boolean(delivery),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("@codemirror") || id.includes("@lezer")) {
              return "vendor-codemirror";
            }
            if (id.includes("katex") || id.includes("@vscode/markdown-it-katex")) {
              return "vendor-katex";
            }
            if (id.includes("highlight.js")) {
              return "vendor-highlight";
            }
            if (id.includes("markdown-it") || id.includes("dompurify")) {
              return "vendor-markdown";
            }
            if (id.includes("@milkdown") || id.includes("prosemirror")) {
              return "vendor-milkdown";
            }
            if (id.includes("lucide-react")) {
              return "vendor-lucide";
            }
          }
        },
      },
    },
  },
  test: {
    // The suite is logic-only; the fast Node environment is the default. The
    // few files that touch the DOM opt in with `// @vitest-environment jsdom`.
    environment: "node",
    setupFiles: ["./src/test/home.ts"],
    // Each file runs in its own worker; under a full-suite load a slow fs test can pass 5 s.
    testTimeout: 20000,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    coverage: {
      provider: "v8",
      // Only the layers that carry logic are measured. `components/` is mostly
      // markup, and a global percentage over it would reward adding untested
      // .tsx files rather than testing the state and domain code. Raise the
      // numbers as those layers get their own tests.
      include: ["src/api/**/*.ts", "src/core/**/*.ts", "src/lib/**/*.ts", "src/store/**/*.ts"],
      exclude: ["src/**/*.test.*", "src/**/__golden__/**"],
      reporter: ["text", "html"],
      // Vitest 5 counts untested files by default, so an untested file drags
      // the number down instead of vanishing from the report.
      // The floor as of 2026-12-22, about two points below the real numbers.
      // CI runs `npm run test:coverage` on Linux and fails below these.
      // The weakest layers are api/ (~70%) and store/ (~72%): cover those before
      // trying to lift the global number with more markup.
      thresholds: {
        statements: 82,
        branches: 70,
        functions: 81,
        lines: 84,
      },
    },
  },
});
