import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizePath } from "vite";
import { defineConfig } from "vitest/config";

const root = normalizePath(fileURLToPath(new URL("./", import.meta.url)));
const sourceRoot = `${root}src/`;
const entry = `${root}index.html`;
/** Paths in `url()` that point at nothing in the project tree: inline data, page anchors, other sites and public/. */
const NOT_A_PROJECT_FILE = /^(?:data:|#|[a-z][a-z\d+.-]*:\/\/|\/)/i;
const STYLE_URL = /url\(\s*["']?([^"')]+)/g;

export default defineConfig({
  // Relative asset paths work from any static hosting path.
  base: "./",
  css: {
    postcss: {
      plugins: [{
        // Runs after @import is inlined, so every rule still names the file it came from.
        postcssPlugin: "app-styles-only-src",
        Once(styles) {
          styles.walk((node) => {
            const file = node.source?.input.file;
            if (file === undefined) return;
            if (!normalizePath(file).startsWith(sourceRoot)) {
              throw node.error(`The app cannot ship ${normalizePath(file)}. App styles must come from src.`);
            }
            if (node.type !== "decl") return;
            for (const [, url] of node.value.matchAll(STYLE_URL)) {
              if (NOT_A_PROJECT_FILE.test(url!)) continue;
              const target = normalizePath(resolve(dirname(file), url!));
              if (!target.startsWith(sourceRoot)) throw node.error(`The app cannot ship ${target}. App files must come from src.`);
            }
          });
        },
      }],
    },
  },
  plugins: [{
    name: "app-bundles-only-src",
    apply: "build",
    generateBundle(_, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        const outside = Object.keys(output.modules).find((id) =>
          !id.startsWith(sourceRoot) && !id.startsWith("\0vite/") && id.split("?", 1)[0] !== entry);
        if (outside) this.error(`The app cannot ship ${outside}. App modules must come from src.`);
      }
    },
  }],
  test: { include: ["tests/**/*.test.ts"] },
});
