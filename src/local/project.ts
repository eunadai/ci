import { Effect, Schema } from "effect"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

export const PROJECT_KEY = "localChecks"

const ProjectConfig = Schema.Struct({
  block: Schema.optionalKey(Schema.Boolean),
  comments: Schema.optionalKey(Schema.Boolean),
  skipInstallIn: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type ProjectConfig = typeof ProjectConfig.Type

export const readProjectConfig = (root: string): ProjectConfig => {
  const file = join(root, "package.json")
  if (!existsSync(file)) return {}
  let pkg: unknown
  try {
    pkg = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    throw new Error(`${file} não é JSON válido`)
  }
  const value = typeof pkg === "object" && pkg !== null ? (pkg as Record<string, unknown>)[PROJECT_KEY] : undefined
  if (value === undefined) return {}
  return Effect.runSync(
    Schema.decodeUnknownEffect(ProjectConfig, { onExcessProperty: "error" })(value).pipe(
      Effect.mapError((e) => new Error(`«${PROJECT_KEY}» inválido em ${file}: ${e.message}`)),
    ),
  )
}

export const expandPath = (
  entry: string,
  root: string,
  env: NodeJS.ProcessEnv,
  home: string = homedir(),
): string | undefined => {
  const variable = /^\$(\w+)(.*)$/s.exec(entry)
  if (variable !== null) {
    const value = env[variable[1] ?? ""]
    return value === undefined || value === "" ? undefined : resolve(root, value + (variable[2] ?? ""))
  }
  if (entry === "~" || entry.startsWith("~/")) return join(home, entry.slice(1))
  return resolve(root, entry)
}
