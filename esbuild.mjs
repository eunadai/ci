// The reusable workflows run dist/ without npm install, so each bundle is self-contained and committed.
import { build } from "esbuild"
import { chmodSync } from "node:fs"

const BANNER = "// Gerado por esbuild.mjs a partir de src/. Não edite à mão."

const entradas = [
  ["src/main.ts", "dist/portao.mjs"],
  ["src/seguranca/main.ts", "dist/seguranca.mjs"],
  ["src/identifiers/main.ts", "dist/identifiers.mjs"],
  ["src/comments/main.ts", "dist/comments.mjs"],
  ["src/limits/main.ts", "dist/limits.mjs"],
  ["src/measure/main.ts", "dist/measure.mjs"],
  ["src/local/main.ts", "dist/local-checks.mjs", true],
]

for (const [entrada, saida, bin] of entradas) {
  await build({
    entryPoints: [entrada],
    bundle: true,
    platform: "node",
    target: "node26",
    format: "esm",
    outfile: saida,
    legalComments: "none",
    banner: { js: bin ? `#!/usr/bin/env node\n${BANNER}` : BANNER },
  })
  if (bin) chmodSync(saida, 0o755)
}
