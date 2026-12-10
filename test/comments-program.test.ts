// The comments workflow at its edge: the status, the annotations and the config from the base, with
// a fake GitHub and the files handed in.
import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { ErroApi, GitHub } from "../src/github.js"
import { CheckError, type Environment, program } from "../src/comments/program.js"
import { pythonComments } from "../src/comments/python.js"

// Every file is new: the diff adds all its lines.
const diff = (files: Record<string, string>) =>
  Object.entries(files).flatMap(([file, text]) => {
    const lines = text.split("\n")
    return [`diff --git a/${file} b/${file}`, "--- /dev/null", `+++ b/${file}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)]
  }).join("\n")

const LONG = "// a\n// b\n// c\n// d\nexport const x = 1"

const setup = (f: { statusHttp?: number } = {}) => {
  const status: Array<{ state: string; description: string }> = []
  const nope = () => Effect.die("não usado")
  const layer = Layer.succeed(GitHub, GitHub.of({
    lerPr: nope,
    lerArquivos: nope,
    lerConfig: nope,
    labelAplicadaPor: nope,
    gravarComentario: nope,
    gravarStatus: (_sha, state, description) =>
      f.statusHttp
        ? Effect.fail(new ErroApi({ mensagem: `POST /statuses respondeu ${f.statusHttp}`, status: f.statusHttp }))
        : Effect.sync(() => void status.push({ state, description })),
  }))
  const log: Array<string> = []
  const env = (files: Record<string, string>, over: Partial<Environment> = {}): Environment => ({
    block: true,
    headSha: "head",
    fork: false,
    runUrl: "https://run",
    diff: diff(files),
    config: undefined,
    readFile: (path) => Effect.succeed(files[path] ?? ""),
    python: (py) => Effect.sync(() => pythonComments(py)),
    log: (s) => void log.push(s),
    appendSummary: () => {},
    ...over,
  })
  return { status, log, env, run: (e: Environment) => Effect.runPromise(program(e).pipe(Effect.provide(layer))) }
}

describe("comments", () => {
  it("bloqueia por padrão: anota cada achado e o status fica failure", async () => {
    const t = setup()
    expect(await t.run(t.env({ "src/a.ts": LONG, "src/b.py": "x = 1  # 2026-11-05\n" }))).toEqual({ ok: false })
    expect(t.status).toEqual([{ state: "failure", description: "2 achados nos comentários novos" }])
    expect(t.log.filter((l) => l.startsWith("::error")).map((l) => l.replace(/\. Um comentário.*$/, "."))).toEqual([
      "::error file=src/a.ts,line=1,title=Comentário longo::Bloco de 4 linhas (o máximo é 3).",
      "::error file=src/b.py,line=1,title=História no comentário::«2026-11-05» (data).",
    ])
  })

  it("com block: false, só avisa", async () => {
    const t = setup()
    expect(await t.run(t.env({ "src/a.ts": LONG }, { block: false }))).toEqual({ ok: true })
    expect(t.status).toEqual([{ state: "success", description: "1 achado nos comentários novos (só aviso)" }])
  })

  // Contract: the config is read from the base; its prefixes turn the ticket rule on, its globs add to the defaults.
  it("os prefixos e o ignore do config da base", async () => {
    const files = { "src/a.ts": "// PES-12\nx()", "legacy/b.ts": LONG }
    const t = setup()
    await t.run(t.env(files))
    expect(t.status).toEqual([{ state: "failure", description: "1 achado nos comentários novos" }])
    const u = setup()
    await u.run(u.env(files, { config: JSON.stringify({ ticketPrefixes: ["PES"], ignore: ["legacy/**"] }) }))
    expect(u.log.filter((l) => l.startsWith("::error")).map((l) => l.replace(/::«(.*?)».*$/, " $1"))).toEqual([
      "::error file=src/a.ts,line=1,title=História no comentário PES-12",
    ])
  })

  it("pula os caminhos padrão, os arquivos que não são código e os gerados", async () => {
    const t = setup()
    const skipped = {
      "dist/a.js": LONG,
      "types/a.d.ts": LONG,
      "db/migrations/0001.ts": LONG,
      "docs/a.ts": LONG,
      "src/a.rb": LONG,
      "src/gen.ts": `// @generated\n${LONG}`,
    }
    expect(await t.run(t.env(skipped))).toEqual({ ok: true })
    expect(t.status).toEqual([{ state: "success", description: "nenhum achado nos comentários novos" }])
  })

  it("um arquivo que o parser não lê é aviso, sem mudar o veredito", async () => {
    const t = setup()
    expect(await t.run(t.env({ "src/a.py": 'x = """aberto\n' }))).toEqual({ ok: true })
    expect(t.log.filter((l) => l.startsWith("::warning"))).toEqual([
      expect.stringMatching(/^::warning file=src\/a\.py,title=Comentários não conferidos::não consegui ler o arquivo: /),
    ])
  })

  it("config inválido ou python3 ausente: não rodou, e com block reprova", async () => {
    const t = setup()
    expect(await t.run(t.env({ "src/a.ts": "x()" }, { config: `{"ticketPrefixes": ["P-1"]}` }))).toEqual({ ok: false })
    expect(t.status[0]?.description).toMatch(/^não rodou: \.github\/comments\.json inválido/)
    const u = setup()
    const python = () => Effect.fail(new CheckError({ message: "o python3 não rodou (spawn python3 ENOENT)" }))
    expect(await u.run(u.env({ "src/a.py": "x = 1\n" }, { python }))).toEqual({ ok: false })
    expect(u.status).toEqual([{ state: "failure", description: "não rodou: o python3 não rodou (spawn python3 ENOENT)" }])
  })

  it("403 no status fora de um fork reprova o job, mesmo só avisando", async () => {
    const t = setup({ statusHttp: 403 })
    expect(await t.run(t.env({ "src/a.ts": "x()" }, { block: false }))).toEqual({ ok: false })
    const f = setup({ statusHttp: 403 })
    expect(await f.run(f.env({ "src/a.ts": "x()" }, { block: false, fork: true }))).toEqual({ ok: true })
  })
})
