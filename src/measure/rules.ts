import { casaAlgum } from "../glob.js"

export interface MeasureConfig {
  readonly repos: ReadonlyArray<string>
  readonly codeExtensions: ReadonlyArray<string>
  readonly testGlobs: ReadonlyArray<string>
  readonly skipGlobs: ReadonlyArray<string>
  readonly instructionGlobs: ReadonlyArray<string>
  readonly team: {
    readonly repo: string
    readonly rules: string
    readonly agents: string
    readonly skills: string
    readonly workflow: string
    readonly datedPatch: string
  }
  readonly tickets: {
    readonly team: string
    readonly signedLabel: string
    readonly dictatesTests: ReadonlyArray<string>
    // The states in which a ticket was given as ready, and the one it goes back to when it was not.
    readonly ready?: ReadonlyArray<string>
    readonly working?: string
  }
}

export type Kind = "test" | "logic" | "other"

export const classifier = (config: MeasureConfig): ((path: string) => Kind) => {
  const isTest = casaAlgum(config.testGlobs)
  const isSkipped = casaAlgum(config.skipGlobs)
  const extensions = new Set(config.codeExtensions)
  return (path) => {
    const name = path.slice(path.lastIndexOf("/") + 1)
    const dot = name.lastIndexOf(".")
    if (dot <= 0 || !extensions.has(name.slice(dot)) || isSkipped(path)) return "other"
    return isTest(path) ? "test" : "logic"
  }
}

export const nonBlankLines = (text: string): number => text.split("\n").filter((line) => line.trim() !== "").length

export const median = (values: ReadonlyArray<number>): number | null => {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

export interface MergedPr {
  readonly createdAt: string
  readonly mergedAt: string
  readonly commitDates: ReadonlyArray<string>
  readonly files: ReadonlyArray<{ readonly path: string; readonly additions: number }>
}

export interface PrStats {
  readonly merged: number
  readonly hoursToMerge: number | null
  readonly reworkedShare: number | null
  readonly overTwiceTestsShare: number | null
}

const share = (count: number, total: number): number | null => (total === 0 ? null : Math.round((count / total) * 100) / 100)

// A PR is reworked when it gets a commit after it was opened: in the T3 flow that includes the review's fixes.
export const prStats = (prs: ReadonlyArray<MergedPr>, kindOf: (path: string) => Kind): PrStats => {
  let reworked = 0
  let heavy = 0
  const hours: number[] = []
  for (const pr of prs) {
    const opened = Date.parse(pr.createdAt)
    hours.push((Date.parse(pr.mergedAt) - opened) / 3_600_000)
    if (pr.commitDates.some((date) => Date.parse(date) > opened)) reworked++
    let tests = 0
    let logic = 0
    for (const file of pr.files) {
      const kind = kindOf(file.path)
      if (kind === "test") tests += file.additions
      else if (kind === "logic") logic += file.additions
    }
    if (logic > 0 && tests > 2 * logic) heavy++
  }
  const middle = median(hours)
  return {
    merged: prs.length,
    hoursToMerge: middle === null ? null : Math.round(middle * 10) / 10,
    reworkedShare: share(reworked, prs.length),
    overTwiceTestsShare: share(heavy, prs.length),
  }
}

export interface TicketStats {
  readonly signed: number
  readonly wordsMedian: number | null
  readonly dictatingShare: number | null
}

export const ticketStats = (descriptions: ReadonlyArray<string>, dictatesTests: ReadonlyArray<string>): TicketStats => {
  const patterns = dictatesTests.map((pattern) => new RegExp(pattern, "imu"))
  const dictating = descriptions.filter((text) => patterns.some((pattern) => pattern.test(text))).length
  return {
    signed: descriptions.length,
    wordsMedian: median(descriptions.map((text) => text.split(/\s+/u).filter(Boolean).length)),
    dictatingShare: share(dictating, descriptions.length),
  }
}

export interface FlowStats {
  readonly finished: number
  readonly returnedShare: number | null
}

export interface Transition {
  readonly from: string | null
  readonly to: string | null
}

// A ticket is reworked when it goes back to work after it was given as ready. A commit after the PR opened
// says less: where the review runs on the open PR, every finding is one.
export const flowStats = (histories: ReadonlyArray<ReadonlyArray<Transition>>, ready: ReadonlyArray<string>, working: string): FlowStats => {
  const returned = histories.filter((history) => history.some((move) => move.to === working && move.from !== null && ready.includes(move.from))).length
  return { finished: histories.length, returnedShare: share(returned, histories.length) }
}

export const datedPatches = (text: string, pattern: string): number => text.match(new RegExp(pattern, "gu"))?.length ?? 0
