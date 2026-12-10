import { Data, Effect, Schema } from "effect"
import { escaparDado } from "../comando.js"
import { GitHub } from "../github.js"
import { casaAlgum } from "../glob.js"
import { type BaseHit, deadGlobs, DEFAULT_WORDS, legacyIgnore, normalize, occurrences } from "./extract.js"
import { CONFIG_PATH, type Finding, passed, type Result, statusDescription, summary, annotations } from "./report.js"

export const Config = Schema.Struct({
  words: Schema.optionalKey(Schema.Array(Schema.String)),
  ignore: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type Config = typeof Config.Type

export class CheckError extends Data.TaggedError("CheckError")<{ readonly message: string }> {}

const decodeConfig = (raw: string | undefined): Effect.Effect<Config, CheckError> => {
  if (raw === undefined) return Effect.succeed({})
  return Effect.try({ try: () => JSON.parse(raw) as unknown, catch: () => new CheckError({ message: `${CONFIG_PATH} não é JSON` }) }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Config, { onExcessProperty: "error" })),
    Effect.mapError((e) => e instanceof CheckError ? e : new CheckError({ message: `${CONFIG_PATH} inválido: ${e.message}` })),
  )
}

export interface Environment {
  readonly block: boolean
  readonly headSha: string
  // A fork's token is read-only, so a 403 on the status is expected there.
  readonly fork: boolean
  readonly runUrl: string
  readonly diff: string
  readonly config: string | undefined
  readonly portuguese: (words: ReadonlyArray<string>) => Effect.Effect<ReadonlySet<string>, CheckError>
  readonly inBase: (identifiers: ReadonlyArray<string>, exclude: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<BaseHit>, CheckError>
  readonly log: (line: string) => void
  readonly appendSummary: (text: string) => void
}

const check = (env: Environment, config: Config, deadIgnore: ReadonlyArray<string>): Effect.Effect<Result, CheckError> =>
  Effect.gen(function* () {
    const allowed = new Set([...DEFAULT_WORDS, ...(config.words ?? [])].map(normalize))
    const found = occurrences(env.diff, config.ignore ?? [])
      .map((o) => ({ ...o, words: o.words.filter((w) => !allowed.has(normalize(w))) }))
      .filter((o) => o.words.length > 0)
    const pt = yield* env.portuguese([...new Set(found.flatMap((o) => o.words))])
    const candidates: ReadonlyArray<Finding> = found
      .map((o) => ({ identifier: o.identifier, words: o.words.filter((w) => pt.has(w)), file: o.file, line: o.line }))
      .filter((f) => f.words.length > 0)
    const exclude = legacyIgnore(config.ignore ?? [])
    const skip = casaAlgum(exclude)
    const hits = candidates.length === 0 ? [] : yield* env.inBase(candidates.map((f) => f.identifier), exclude)
    const legacy = new Set(hits.filter((h) => !skip(h.file)).map((h) => h.identifier))
    return {
      block: env.block,
      findings: candidates.filter((f) => !legacy.has(f.identifier)),
      legacy: candidates.filter((f) => legacy.has(f.identifier)).length,
      error: undefined,
      deadIgnore,
    } satisfies Result
  })

const failed = (env: Environment, e: CheckError, deadIgnore: ReadonlyArray<string>): Result =>
  ({ block: env.block, findings: [], legacy: 0, error: e.message, deadIgnore })

export const result = (env: Environment): Effect.Effect<Result> =>
  decodeConfig(env.config).pipe(
    Effect.flatMap((config) => {
      const deadIgnore = deadGlobs(config.ignore ?? [])
      return check(env, config, deadIgnore).pipe(Effect.catch((e) => Effect.succeed(failed(env, e, deadIgnore))))
    }),
    Effect.catch((e) => Effect.succeed(failed(env, e, []))),
  )

export const program = (env: Environment): Effect.Effect<{ readonly ok: boolean }, never, GitHub> =>
  Effect.gen(function* () {
    const gh = yield* GitHub
    const r = yield* result(env)
    const ok = passed(r)

    for (const line of annotations(r)) env.log(line)
    const text = summary(r)
    env.log(text)
    env.appendSummary(text)

    let noPermission = false
    yield* gh.gravarStatus(env.headSha, ok ? "success" : "failure", statusDescription(r), env.runUrl).pipe(
      Effect.catch((e) => {
        const forbidden = e.status === 403 && !env.fork
        noPermission = forbidden
        const message = forbidden
          ? `não consegui gravar o status «identifiers» (403): dê ao job do caller a permissão statuses: write. ${e.mensagem}`
          : `não consegui gravar o status «identifiers»: ${e.mensagem}`
        return Effect.sync(() => env.log(`::${forbidden ? "error" : "warning"} title=Identificadores::${escaparDado(message)}`))
      }),
    )
    return { ok: ok && !noPermission }
  })
