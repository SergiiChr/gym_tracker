import { fileURLToPath } from "node:url";
import { normalizePath } from "vite";
import { defineConfig } from "vitest/config";

const root = normalizePath(fileURLToPath(new URL("./", import.meta.url)));
const sourceRoot = `${root}src/`;
const entry = `${root}index.html`;

export default defineConfig({
  // Relative asset paths work from any static hosting path.
  base: "./",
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
