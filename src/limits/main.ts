import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { escaparDado } from "../comando.js"
import { type Caps, CONFIG_PATH, judge, message, parseCaps, type Size, sizeOf } from "./rules.js"

const env = process.env
const base = env.BASE_SHA ?? ""

const fail = (text: string): never => {
  console.log(`::error title=Tetos::${escaparDado(text)}`)
  process.exit(1)
}

const git = (args: ReadonlyArray<string>): string => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })

const filesIn = (path: string): ReadonlyArray<string> =>
  statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => filesIn(join(path, name))) : [path]

const read = (raw: string): Caps => {
  const caps = parseCaps(raw)
  return typeof caps === "string" ? fail(caps) : caps
}

if (!existsSync(CONFIG_PATH)) fail(`falta ${CONFIG_PATH}`)
const caps = read(readFileSync(CONFIG_PATH, "utf8"))

const sizes = new Map<string, Size>()
for (const path of Object.keys(caps)) {
  if (existsSync(path)) sizes.set(path, sizeOf(filesIn(path).map((file) => readFileSync(file, "utf8"))))
}

// A first push has no "before" commit: it comes as zeros.
let baseCaps: Caps | undefined
if (base !== "" && !/^0+$/.test(base)) {
  try {
    git(["cat-file", "-e", `${base}^{commit}`])
  } catch {
    fail(`o commit da base ${base} não está no checkout`)
  }
  try {
    baseCaps = read(git(["show", `${base}:${CONFIG_PATH}`]))
  } catch {
    baseCaps = undefined
  }
}

const findings = judge(caps, sizes, baseCaps)
for (const f of findings) console.log(`::error title=Tetos::${escaparDado(message(f))}`)

const rows = Object.entries(caps).flatMap(([path, measures]) =>
  Object.entries(measures).map(([measure, cap]) => `| ${path} | ${sizes.get(path)?.[measure as keyof Size] ?? "não existe"} | ${cap} |`),
)
const summary = `## Tetos\n\n| Caminho | Tamanho | Teto |\n|---|---|---|\n${rows.join("\n")}\n\n${findings.length ? findings.map((f) => `- ${message(f)}`).join("\n") : "Tudo dentro dos tetos."}\n`
console.log(summary)
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary)
process.exitCode = findings.length ? 1 : 0
