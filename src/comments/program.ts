import { Data, Effect, Schema } from "effect"
import { escaparDado } from "../comando.js"
import { GitHub } from "../github.js"
import { parseDiff } from "../identifiers/extract.js"
import { annotations, passed, type Result, statusDescription, summary, type Unreadable } from "./report.js"
import { CONFIG_PATH, type Finding, ignored, isGenerated, judge } from "./rules.js"
import { type Comment, jsComments, languageOf, Unparsable } from "./scan.js"

export const Config = Schema.Struct({
  ticketPrefixes: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9]*$/)))),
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
  readonly readFile: (path: string) => Effect.Effect<string, CheckError>
  readonly python: (files: ReadonlyMap<string, string>) => Effect.Effect<ReadonlyMap<string, ReadonlyArray<Comment> | string>, CheckError>
  readonly log: (line: string) => void
  readonly appendSummary: (text: string) => void
}

const check = (env: Environment, config: Config): Effect.Effect<Result, CheckError> =>
  Effect.gen(function* () {
    const skip = ignored(config.ignore ?? [])
    const added = new Map<string, Set<number>>()
    for (const l of parseDiff(env.diff).lines) {
      if (languageOf(l.file) === undefined || skip(l.file)) continue
      added.set(l.file, (added.get(l.file) ?? new Set()).add(l.line))
    }
    const texts = new Map<string, string>()
    for (const file of added.keys()) {
      const text = yield* env.readFile(file)
      if (!isGenerated(text)) texts.set(file, text)
    }
    const python = yield* env.python(new Map([...texts].filter(([f]) => languageOf(f) === "python")))
    const findings: Array<Finding> = []
    const unreadable: Array<Unreadable> = []
    for (const [file, text] of texts) {
      const language = languageOf(file)!
      let comments: ReadonlyArray<Comment> | string
      try {
        comments = language === "python" ? python.get(file) ?? [] : jsComments(text, language)
      } catch (e) {
        if (!(e instanceof Unparsable)) throw e
        comments = e.message
      }
      if (typeof comments === "string") unreadable.push({ file, reason: comments })
      else findings.push(...judge(file, language, comments, added.get(file)!, config.ticketPrefixes ?? []))
    }
    return { block: env.block, findings, unreadable, error: undefined } satisfies Result
  })

export const result = (env: Environment): Effect.Effect<Result> =>
  decodeConfig(env.config).pipe(
    Effect.flatMap((config) => check(env, config)),
    Effect.catch((e) => Effect.succeed({ block: env.block, findings: [], unreadable: [], error: e.message } satisfies Result)),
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
          ? `não consegui gravar o status «comments» (403): dê ao job do caller a permissão statuses: write. ${e.mensagem}`
          : `não consegui gravar o status «comments»: ${e.mensagem}`
        return Effect.sync(() => env.log(`::${forbidden ? "error" : "warning"} title=Comentários::${escaparDado(message)}`))
      }),
    )
    return { ok: ok && !noPermission }
  })
