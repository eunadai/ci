import { Data, Effect, Schema } from "effect"

export const Config = Schema.Struct({
  tamanho: Schema.optionalKey(
    Schema.Struct({
      limite: Schema.Int.check(Schema.isGreaterThan(0)),
      ignorar: Schema.optionalKey(Schema.Array(Schema.String)),
      labelAprovado: Schema.optionalKey(Schema.String),
      // Needed in an organization's repo: the org is the owner, and it never applies a label.
      aprovadores: Schema.optionalKey(Schema.Array(Schema.NonEmptyString).check(Schema.isNonEmpty())),
      contar: Schema.optionalKey(Schema.Literals(["adicionadas", "adicionadas-e-removidas"])),
    }),
  ),
  soDocs: Schema.optionalKey(Schema.Array(Schema.String)),
  isento: Schema.optionalKey(Schema.Struct({ headRef: Schema.String, autor: Schema.String })),
})
export type Config = typeof Config.Type

export class ConfigInvalida extends Data.TaggedError("ConfigInvalida")<{ readonly mensagem: string }> {}

export const decodeConfig = (u: unknown): Effect.Effect<Config, ConfigInvalida> =>
  Schema.decodeUnknownEffect(Config, { onExcessProperty: "error" })(u).pipe(
    Effect.mapError((erro) => new ConfigInvalida({ mensagem: `.github/portao.json inválido: ${erro.message}` })),
  )

export const parseConfig = (texto: string): Effect.Effect<Config, ConfigInvalida> =>
  Effect.try({
    try: () => JSON.parse(texto) as unknown,
    catch: () => new ConfigInvalida({ mensagem: ".github/portao.json no base não é JSON válido" }),
  }).pipe(Effect.flatMap(decodeConfig))

export const LABEL_APROVADO_PADRAO = "aprovado-nadai"

export type Contar = NonNullable<NonNullable<Config["tamanho"]>["contar"]>
export const CONTAR_PADRAO: Contar = "adicionadas-e-removidas"

export const IGNORAR_PADRAO: ReadonlyArray<string> = [
  "docs/**",
  "**/*.md",
  "**/*.test.*",
  "**/*.spec.*",
  "**/test/**",
  "**/testes/**",
  "**/__tests__/**",
  "**/e2e/**",
  "**/generated/**",
  "**/migrations/meta/**",
  "**/package-lock.json",
  "**/*.lock",
  "**/*.json",
  "**/*.{woff,woff2,ttf,otf,png,jpg,jpeg,gif,webp,ico,pdf,mp4,mp3,db,sqlite}",
]

// Must be checked before IGNORAR_PADRAO: these JSON files count as code.
export const SEMPRE_CONTA: ReadonlyArray<string> = ["**/package.json", "**/tsconfig*.json"]

// Any workflow can write the «portao» status, and the check configs loosen a check once merged.
export const ARQUIVOS_SENSIVEIS: ReadonlyArray<string> = [".github/portao.json", ".github/identifiers.json", ".github/comments.json", ".github/workflows/**"]
