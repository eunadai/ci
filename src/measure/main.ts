import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cloneShallow, finishedTickets, mergedPrs, repoSnapshot, signedTickets, teamSnapshot, tokenFor } from "./collect.js"
import { type Measure, type RepoMeasure, renderReport } from "./report.js"
import { classifier, flowStats, type MeasureConfig, prStats, ticketStats } from "./rules.js"

const env = process.env
const config = JSON.parse(readFileSync(env.MEASURE_CONFIG ?? "measure.json", "utf8")) as MeasureConfig
const out = env.OUT_DIR ?? "measures"
const days = Number(env.MEASURE_DAYS ?? "7")
const date = new Date().toISOString().slice(0, 10)
const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
mkdirSync(out, { recursive: true })
const work = mkdtempSync(join(tmpdir(), "measure-"))

const secrets = Object.entries(env).filter(([name, value]) => /TOKEN|KEY/.test(name) && value && value.length >= 8).map(([, value]) => value!)
const failure = (error: unknown): string => {
  let text = (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 200)
  for (const secret of secrets) text = text.replaceAll(secret, "***")
  return text
}

// One clone per repository: the team's repository may also be one of the measured ones.
const clones = new Map<string, Promise<string>>()
const cloned = (repo: string): Promise<string> => {
  const dir = join(work, repo.replace("/", "__"))
  const clone = clones.get(repo) ?? cloneShallow(repo, tokenFor(repo, env), dir).then(() => dir)
  clones.set(repo, clone)
  return clone
}

const team = await cloned(config.team.repo).then((dir) => teamSnapshot(dir, config)).catch((error) => ({ error: failure(error) }))

const tickets = env.LINEAR_API_KEY
  ? await signedTickets(since, env.LINEAR_API_KEY, config).then((found) => ticketStats(found, config.tickets.dictatesTests)).catch((error) => ({ error: failure(error) }))
  : { error: "sem LINEAR_API_KEY" }

const { ready, working } = config.tickets
const flow =
  ready === undefined || working === undefined || !env.LINEAR_API_KEY
    ? undefined
    : await finishedTickets(since, env.LINEAR_API_KEY, config).then((found) => flowStats(found, ready, working)).catch((error) => ({ error: failure(error) }))

const repos: RepoMeasure[] = []
for (const repo of config.repos) {
  try {
    const snapshot = await repoSnapshot(await cloned(repo), config)
    const prs = prStats(await mergedPrs(repo, since, tokenFor(repo, env)), classifier(config))
    repos.push({ repo, ...snapshot, prs })
  } catch (error) {
    repos.push({ repo, error: failure(error) })
  }
}
rmSync(work, { recursive: true, force: true })

const measure: Measure = { date, since, team, tickets, ...(flow === undefined ? {} : { flow }), repos }
const earlier = readdirSync(out).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name) && name < `${date}.json`).sort().at(-1)
const before = earlier ? (JSON.parse(readFileSync(join(out, earlier), "utf8")) as Measure) : undefined
writeFileSync(join(out, `${date}.json`), `${JSON.stringify(measure, null, 2)}\n`)
writeFileSync(join(out, "README.md"), renderReport(measure, before))
console.log(renderReport(measure, before))
if (repos.every((repo) => repo.error !== undefined)) process.exitCode = 1
