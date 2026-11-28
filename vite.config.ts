import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizePath } from "vite";
import { defineConfig } from "vitest/config";

const sourceRoot = normalizePath(fileURLToPath(new URL("./src/", import.meta.url)));

export default defineConfig({
  // Relative asset paths work from any static hosting path.
  base: "./",
  plugins: [{
    name: "app-imports-stay-in-src",
    apply: "build",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer?.startsWith(sourceRoot)) return;
      if (source.startsWith(".") && normalizePath(resolve(dirname(importer), source)).startsWith(sourceRoot)) return;
      this.error(`${importer} imports ${source}. App imports must stay in src.`);
    },
  }],
  test: { include: ["tests/**/*.test.ts"] },
});
