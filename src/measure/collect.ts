import { execFile } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { casaAlgum, globParaRegex } from "../glob.js"
import type { RepoMeasure, TeamMeasure } from "./report.js"
import { classifier, datedPatches, type MeasureConfig, type MergedPr, nonBlankLines, type Transition } from "./rules.js"

const exec = promisify(execFile)

// One token may not reach every owner (a fine-grained token has one owner), so each owner can have its own.
export const tokenFor = (repo: string, env: NodeJS.ProcessEnv): string => {
  const owner = repo.split("/")[0]!.toUpperCase().replace(/[^A-Z0-9]/g, "_")
  return env[`MEASURE_GITHUB_TOKEN_${owner}`] || env.MEASURE_GITHUB_TOKEN || ""
}

// The token goes in the environment, not in the URL or the arguments, which a failed command echoes in its error.
export const cloneShallow = async (repo: string, token: string, dir: string): Promise<void> => {
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64")
  await exec("git", ["clone", "--quiet", "--depth", "1", `https://github.com/${repo}.git`, dir], {
    env: { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`, GIT_TERMINAL_PROMPT: "0" },
  })
}

const trackedFiles = async (dir: string): Promise<string[]> =>
  (await exec("git", ["-C", dir, "ls-files", "-z"], { maxBuffer: 64 * 1024 * 1024 })).stdout.split("\0").filter(Boolean)

const kilobytes = (dir: string, files: ReadonlyArray<string>): number => Math.round(files.reduce((sum, file) => sum + statSync(join(dir, file)).size, 0) / 1024)

export const repoSnapshot = async (dir: string, config: MeasureConfig): Promise<Omit<RepoMeasure, "repo" | "prs">> => {
  const kindOf = classifier(config)
  const isInstruction = casaAlgum(config.instructionGlobs)
  const files = await trackedFiles(dir)
  let logic = 0
  let tests = 0
  let largestTest: { path: string; lines: number } | null = null
  for (const path of files) {
    const kind = kindOf(path)
    if (kind === "other") continue
    const lines = nonBlankLines(readFileSync(join(dir, path), "utf8"))
    if (kind === "logic") logic += lines
    else {
      tests += lines
      if (!largestTest || lines > largestTest.lines) largestTest = { path, lines }
    }
  }
  return {
    logic,
    tests,
    ratio: logic === 0 ? null : Math.round((tests / logic) * 100) / 100,
    largestTest,
    instructionsKb: kilobytes(dir, files.filter(isInstruction)),
  }
}

export const teamSnapshot = async (dir: string, config: MeasureConfig): Promise<TeamMeasure> => {
  const files = await trackedFiles(dir)
  const pick = (glob: string) => files.filter((file) => globParaRegex(glob).test(file))
  const [rules, agents, skills] = [pick(config.team.rules), pick(config.team.agents), pick(config.team.skills)]
  const skillsPrefix = config.team.skills.slice(0, config.team.skills.indexOf("*"))
  return {
    rulesKb: kilobytes(dir, rules),
    agentsKb: kilobytes(dir, agents),
    skillsKb: kilobytes(dir, skills),
    skills: new Set(skills.map((file) => file.slice(skillsPrefix.length).split("/")[0])).size,
    workflowLines: readFileSync(join(dir, config.team.workflow), "utf8").split("\n").length,
    datedPatches: [...rules, ...agents].reduce((sum, file) => sum + datedPatches(readFileSync(join(dir, file), "utf8"), config.team.datedPatch), 0),
  }
}

const graphql = async (url: string, authorization: string, query: string, variables: Record<string, unknown>): Promise<any> => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization, "User-Agent": "eunadai-ci-measure" },
    body: JSON.stringify({ query, variables }),
  })
  const body = (await response.json()) as { data?: unknown; errors?: ReadonlyArray<{ message: string }> }
  if (!response.ok || body.errors?.length) throw new Error(`${response.status} ${body.errors?.map((error) => error.message).join("; ") ?? ""}`.trim())
  return body.data
}

const PRS = `query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 50, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { ... on PullRequest { createdAt mergedAt
    commits(first: 100) { nodes { commit { committedDate } } }
    files(first: 100) { nodes { path additions } } } } } }`

// GitHub caps both lists at 100 per PR, so a very large PR is counted in part.
export const mergedPrs = async (repo: string, since: string, token: string): Promise<MergedPr[]> => {
  const prs: MergedPr[] = []
  let after: string | null = null
  do {
    const data = await graphql("https://api.github.com/graphql", `Bearer ${token}`, PRS, { q: `repo:${repo} is:pr is:merged merged:>=${since}`, after })
    for (const node of data.search.nodes) {
      if (!node?.mergedAt) continue
      prs.push({
        createdAt: node.createdAt,
        mergedAt: node.mergedAt,
        commitDates: node.commits.nodes.map((commit: any) => commit.commit.committedDate),
        files: node.files?.nodes ?? [],
      })
    }
    after = data.search.pageInfo.hasNextPage ? data.search.pageInfo.endCursor : null
  } while (after)
  return prs
}

const TICKETS = `query($filter: IssueFilter, $after: String) { issues(first: 100, after: $after, filter: $filter) {
  pageInfo { hasNextPage endCursor } nodes { description } } }`

export const signedTickets = async (since: string, apiKey: string, config: MeasureConfig): Promise<string[]> => {
  const filter = { team: { key: { eq: config.tickets.team } }, labels: { name: { eq: config.tickets.signedLabel } }, createdAt: { gte: since } }
  const descriptions: string[] = []
  let after: string | null = null
  do {
    const data = await graphql("https://api.linear.app/graphql", apiKey, TICKETS, { filter, after })
    descriptions.push(...data.issues.nodes.map((issue: { description: string | null }) => issue.description ?? ""))
    after = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null
  } while (after)
  return descriptions
}

const FINISHED = `query($filter: IssueFilter, $after: String) { issues(first: 50, after: $after, filter: $filter) {
  pageInfo { hasNextPage endCursor } nodes { history(first: 100) { nodes { fromState { name } toState { name } } } } } }`

// The state changes of each ticket of the team finished since a date.
export const finishedTickets = async (since: string, apiKey: string, config: MeasureConfig): Promise<Transition[][]> => {
  const filter = { team: { key: { eq: config.tickets.team } }, completedAt: { gte: since } }
  const histories: Transition[][] = []
  let after: string | null = null
  do {
    const data = await graphql("https://api.linear.app/graphql", apiKey, FINISHED, { filter, after })
    for (const issue of data.issues.nodes) {
      histories.push(issue.history.nodes.map((move: any) => ({ from: move.fromState?.name ?? null, to: move.toState?.name ?? null })))
    }
    after = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null
  } while (after)
  return histories
}
