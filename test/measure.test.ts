import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { renderReport } from "../src/measure/report.js"
import { tokenFor } from "../src/measure/collect.js"
import { classifier, datedPatches, flowStats, type MeasureConfig, prStats, ticketStats } from "../src/measure/rules.js"

const config = JSON.parse(readFileSync("measure.example.json", "utf8")) as MeasureConfig
const kindOf = classifier(config)

// Pure rules of the weekly measure, read with measure.example.json.
describe("measure", () => {
  it.each([
    ["apps/mobile/src/account/client.ts", "logic"],
    ["apps/mobile/src/account/account.test.ts", "test"],
    ["testes/helpers.ts", "test"],
    ["tests/test_relay.py", "test"],
    ["app/e2e/home.spec.ts", "test"],
    ["packages/ui/src/gerado/tema.ts", "other"],
    ["prototipo/src/core.js", "other"],
    ["apps/api/dist/server.js", "other"],
    ["src/types.d.ts", "other"],
    ["README.md", "other"],
  ])("%s is %s", (path, kind) => {
    expect(kindOf(path)).toBe(kind)
  })

  const pr = (minutes: number, commitsAfter: number, logic: number, tests: number) => ({
    createdAt: "2026-12-01T10:00:00Z",
    mergedAt: new Date(Date.parse("2026-12-01T10:00:00Z") + minutes * 60_000).toISOString(),
    commitDates: ["2026-12-01T09:00:00Z", ...Array.from({ length: commitsAfter }, () => "2026-12-01T10:05:00Z")],
    files: [{ path: "src/a.ts", additions: logic }, { path: "src/a.test.ts", additions: tests }, { path: "docs/x.md", additions: 999 }],
  })

  it.each([
    ["no PR", [], { merged: 0, hoursToMerge: null, reworkedShare: null, overTwiceTestsShare: null }],
    ["one clean PR", [pr(30, 0, 100, 100)], { merged: 1, hoursToMerge: 0.5, reworkedShare: 0, overTwiceTestsShare: 0 }],
    ["a commit after opening is rework, docs do not count", [pr(30, 1, 10, 21), pr(90, 0, 10, 20)], { merged: 2, hoursToMerge: 1, reworkedShare: 0.5, overTwiceTestsShare: 0.5 }],
    ["tests without logic are not over 2×", [pr(60, 0, 0, 500)], { merged: 1, hoursToMerge: 1, reworkedShare: 0, overTwiceTestsShare: 0 }],
  ])("PRs: %s", (_name, prs, stats) => {
    expect(prStats(prs, kindOf)).toEqual(stats)
  })

  it.each([
    ["the pilot's note", "## Notas\n\n* **Testes:** quem implementa escolhe a prova.", false],
    ["a numbered test", "describe('test 9: a queda', …)", true],
    ["a Testes section", "## Resultado\n\nx\n\n## Testes\n\n1. entra", true],
    ["one test per row", "Um teste por linha e por estado do plano.", true],
    ["each rule has a test", "Cada regra da tabela tem teste.", true],
    ["a result only", "Quem entra vê a própria conta.", false],
  ])("a ticket that dictates tests: %s", (_name, text, dictates) => {
    expect(ticketStats([text], config.tickets.dictatesTests).dictatingShare).toBe(dictates ? 1 : 0)
  })

  it("dated patches count the owner's name with a day and month, nothing else", () => {
    expect(datedPatches("(Nadai, 10/12) a · Nadai, 1/2: b · Nadai disse · 10/12", config.team.datedPatch)).toBe(2)
  })

  it.each([
    ["the owner's own token", "outro-dono/app", "outro"],
    ["the shared token when the owner has none", "dono/app", "shared"],
  ])("token: %s", (_name, repo, token) => {
    expect(tokenFor(repo, { MEASURE_GITHUB_TOKEN: "shared", MEASURE_GITHUB_TOKEN_OUTRO_DONO: "outro" })).toBe(token)
  })

  // Pure rule: a ticket is reworked when it goes back to work after it was given as ready.
  it.each([
    ["straight through", [["Todo", "In Progress"], ["In Progress", "In Review"], ["In Review", "Merging"], ["Merging", "Done"]], 0],
    ["sent back from review", [["In Progress", "In Review"], ["In Review", "In Progress"], ["In Progress", "In Review"]], 1],
    ["sent back from the merge", [["In Review", "Merging"], ["Merging", "In Progress"]], 1],
    ["blocked and resumed, never given as ready", [["In Progress", "Blocked"], ["Blocked", "In Progress"]], 0],
  ])("flow: %s", (_name, moves, returned) => {
    const history = moves.map(([from, to]) => ({ from: from!, to: to! }))
    expect(flowStats([history], ["In Review", "Merging"], "In Progress")).toEqual({ finished: 1, returnedShare: returned })
  })

  it("the report shows each change since the last measure", () => {
    const team = { rulesKb: 91, agentsKb: 94, skillsKb: 230, skills: 26, workflowLines: 4094, datedPatches: 47 }
    const repo = { repo: "o/r", logic: 100, tests: 167, ratio: 1.67, largestTest: { path: "a.test.ts", lines: 50 }, instructionsKb: 12, prs: prStats([], kindOf) }
    const before = { date: "2026-12-04", since: "2026-11-27", team, tickets: { error: "sem LINEAR_API_KEY" }, repos: [repo] }
    const now = { date: "2026-12-11", since: "2026-12-04", team: { ...team, datedPatches: 40 }, tickets: { signed: 3, wordsMedian: 410, dictatingShare: 1 / 3 }, repos: [{ ...repo, ratio: 1.5 }, { repo: "o/x", error: "404" }] }
    const text = renderReport(now, before)
    expect(text).toContain("| 40 (−7) |")
    expect(text).toContain("| 3 | 410 | 33% |")
    expect(text).toContain("| o/r | 1,50 (−0,17) |")
    expect(text).toContain("| o/x | não deu para medir: 404 |")
  })
})
