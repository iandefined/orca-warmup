import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  pack: {
    entry: {
      "worker.ts": "src/worker.ts",
      "panel.tsx": "src/panel.tsx",
      "panel.check.ts": "src/panel.check.ts",
      "panel.test.tsx": "src/panel.test.tsx",
      "worker.test.ts": "src/worker.test.ts"
    },
    outDir: "dist/src",
    outputOptions: { entryFileNames: "[name]" },
    target: "es2022",
    deps: { neverBundle: [/^orca(?:\/|$)/, /^node:/] },
    dts: false,
    copy: [{ from: "orca-plugin.json", to: "dist" }]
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
