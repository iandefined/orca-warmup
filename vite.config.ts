import { isWindows } from "std-env";
import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  pack: {
    entry: {
      "agents.js": "src/ui/agents/agents.ts",
      "worker.ts": "src/worker.ts",
      "worker.test.ts": "src/worker.test.ts"
    },
    outDir: "dist/src",
    outputOptions: { entryFileNames: "[name]" },
    target: "es2022",
    deps: {
      alwaysBundle: ["std-env", "zod"],
      onlyBundle: ["std-env", "zod"],
      neverBundle: [/^orca(?:\/|$)/, /^node:/]
    },
    dts: false,
    copy: [
      { from: "orca-plugin.json", to: "dist" },
      { from: "LICENSE", to: "dist" },
      { from: "assets/warmup.png", to: "dist/assets" },
      { from: "assets/lucide-license.txt", to: "dist/assets" },
      { from: "assets/orca-license.txt", to: "dist/assets" },
      { from: "node_modules/std-env/LICENCE", to: "dist/licenses/std-env" },
      { from: "node_modules/zod/LICENSE", to: "dist/licenses/zod" },
      { from: "src/ui/agents/agents.html", to: "dist/src" },
      { from: "src/ui/agents/agents.css", to: "dist/src" },
      ...(isWindows ? [{ from: "src/platform/process/warmup-launcher.exe", to: "dist/src" }] : [])
    ]
  },
  fmt: {
    printWidth: 120,
    singleQuote: false,
    semi: true,
    trailingComma: "none",
    sortPackageJson: true,
    sortImports: true
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true
    },
    rules: {
      "sort-imports": ["error", { ignoreDeclarationSort: true }]
    },
    overrides: [
      {
        files: ["src/**/*.ts", "src/**/*.tsx"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  regex: "^\\.\\.(?:/|$)|^\\./[^/]+/",
                  message: "Use @/ for cross-directory imports and ./ for neighboring files."
                }
              ]
            }
          ]
        }
      }
    ]
  },
  test: {
    include: ["src/**/__tests__/*.unit.ts"]
  }
});
