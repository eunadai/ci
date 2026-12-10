// Pure: the comment rules of docs/convencoes/comentarios.md that a machine can check, on the comments
// a PR adds or changes. A block longer than 3 lines, and history (ticket, PR, commit, date, agent) in
// an added comment line. Whether a comment explains a why or repeats the code is never judged here.
import { DEFAULT_IGNORE as IDENTIFIERS_IGNORE } from "../identifiers/extract.js"
import { casaAlgum } from "../glob.js"
import type { Comment, Language } from "./scan.js"

export const CONFIG_PATH = ".github/comments.json"

export const MAX_LINES = 3

export const DEFAULT_IGNORE: ReadonlyArray<string> = [
  ...IDENTIFIERS_IGNORE,
  "**/migrations/**",
  "**/__snapshots__/**",
  "**/*.snap",
  "**/*.d.ts",
  "**/{vendor,node_modules}/**",
]

export const ignored = (ignore: ReadonlyArray<string>): ((path: string) => boolean) => casaAlgum([...DEFAULT_IGNORE, ...ignore])

export type Rule = "long-block" | "ticket" | "pr" | "commit" | "date" | "agent"

export interface Finding {
  readonly file: string
  readonly line: number
  readonly rule: Rule
  // The matched text, or the block's size for a long block.
  readonly match: string
}

// A comment's text without its delimiters: `//`, `/* */`, a JSDoc's leading `*`s, Python's `#`.
const body = (c: Comment): string =>
  c.lines
    .join("\n")
    .replace(/^\s*(?:\/\/|\/\*+|#)/, "")
    .replace(/\*+\/\s*$/, "")
    .split("\n")
    .map((l) => l.replace(/^\s*\*+(?!\/)\s?/, ""))
    .join("\n")
    .trim()

// Tool directives and magic comments: they talk to a tool, not to a person.
const JS_DIRECTIVES: ReadonlyArray<RegExp> = [
  /^\/\s*<(?:reference|amd-module|amd-dependency)\b/,
  /^@ts-(?:expect-error|ignore|nocheck|check)\b/,
  /^(?:eslint|oxlint|stylelint)-(?:disable|enable)/,
  /^(?:prettier|biome|deno-lint|dprint)-ignore\b/,
  /^(?:istanbul|v8|c8)\s+ignore\b/,
  /[#@]__(?:PURE|NO_SIDE_EFFECTS)__/,
  /^@jsx(?:Runtime|ImportSource|Frag)?\b/,
  /^webpack[A-Z]\w*\s*:/,
  /^[#@]\s*source(?:Mapping)?URL=/,
  /^@(?:vitest|jest)-environment\b/,
  /^@(?:refresh|flow|noflow|format|vite-ignore)\b/,
  /^(?:cspell|spell-checker|gitleaks):/,
  /^(?:nosemgrep|NOSONAR|noinspection)\b/,
  /^#?(?:end)?region\b/,
]

// Only in a block comment: `// global state…` is prose, `/* global x */` is ESLint's.
const JS_BLOCK_DIRECTIVE = /^(?:eslint|eslint-env|global|globals|exported|jshint|jslint)\s/

const PY_DIRECTIVE = /^(?:type:|noqa\b|pragma:|fmt:\s*(?:off|on|skip)\b|isort:|pylint:|mypy:|pyright:|ruff:|nosec\b|nosemgrep\b|pyre-|yapf:|flake8[:\s]|cspell:)/
const PY_ENCODING = /^[ \t\f]*#.*?coding[:=][ \t]*[-\w.]+/

// A JSDoc that types a JS file: TypeScript's checkJs reads it as code.
const JSDOC_TYPE = /@(?:type|param|returns?|typedef|template|callback|property|prop|satisfies|import|enum|this|extends|augments|implements)\s*\{/

const isDirective = (c: Comment, language: Language): boolean => {
  const text = body(c)
  const raw = c.lines[0]?.trimStart() ?? ""
  if (language === "python") {
    return (c.line === 1 && raw.startsWith("#!")) || (c.line <= 2 && PY_ENCODING.test(raw)) || PY_DIRECTIVE.test(text)
  }
  if (JS_DIRECTIVES.some((re) => re.test(text))) return true
  if (raw.startsWith("/*") && JS_BLOCK_DIRECTIVE.test(text)) return true
  return language === "js" && raw.startsWith("/**") && JSDOC_TYPE.test(text)
}

const LICENCE = /\b(?:copyright|licen[cs]ed?|SPDX-License-Identifier)\b/i

const isLicence = (block: ReadonlyArray<Comment>): boolean =>
  block.some((c) => /@(?:license|preserve)\b/.test(body(c)) || c.lines[0]?.trimStart().startsWith("/*!")) ||
  (block.every((c) => c.beforeCode) && block.some((c) => LICENCE.test(body(c))))

// A file a tool wrote: its comments are the tool's.
export const isGenerated = (text: string): boolean => text.split("\n", 10).some((l) => l.includes("@generated"))

// Comments on consecutive lines are one block, as a reader sees them. A comment after code on its
// line is a block of its own: a column of trailing comments is not one long explanation.
export const blocks = (comments: ReadonlyArray<Comment>): ReadonlyArray<ReadonlyArray<Comment>> => {
  const out: Array<Array<Comment>> = []
  // The last line of the current block while it can still grow.
  let end = Number.NEGATIVE_INFINITY
  for (const c of [...comments].sort((a, b) => a.line - b.line)) {
    const last = c.line + c.lines.length - 1
    const current = out.at(-1)
    if (current !== undefined && c.standalone && c.line <= end + 1) {
      current.push(c)
      end = Math.max(end, last)
    } else {
      out.push([c])
      end = c.standalone ? last : Number.NEGATIVE_INFINITY
    }
  }
  return out
}

const MONTHS_PT = "janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro"
const MONTHS_EN = "January|February|March|April|May|June|July|August|September|October|November|December"
const DAY = String.raw`(?:0?[1-9]|[12]\d|3[01])`
const MONTH = String.raw`(?:0?[1-9]|1[0-2])`

// An opening quote before a match: an example or a literal, not a reference (`«31 de outubro de 2027»`).
const Q = String.raw`"'\x60«“‘`

const HISTORY: ReadonlyArray<readonly [Rule, RegExp]> = [
  // `PR 1c` and `PR 2c2` name a PR of a stack.
  ["pr", new RegExp(String.raw`(?<![${Q}])(?:\bPR\s?#?\d+[a-z\d]*\b|\bpull request\s#?\d+\b)`, "gi")],
  // `#123` as a whole token: not `a#1`, `&#123;`, `#!` or a colour (`#fff`, `#a1b2c3`, `#767676`, `#000`).
  ["pr", new RegExp(String.raw`(?<![\w&#/${Q}])(?<!PR\s?)#(?!(\d)\1{2,3}\b|\d{6}\b|\d{8}\b)\d+\b(?![\w-])`, "g")],
  // 7 to 40 lowercase hex with a digit and a letter, as a whole token: not `#a1b2c3d`, not `0x…`.
  ["commit", new RegExp(String.raw`(?<![\w#.${Q}-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![\w.-])`, "g")],
  ["date", new RegExp(String.raw`(?<![${Q}])\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b`, "g")],
  ["date", new RegExp(String.raw`(?<![${Q}])\b${DAY}/${MONTH}(?:/|,?\s+(?:de\s+)?)(?:19|20)\d{2}\b`, "g")],
  ["date", new RegExp(String.raw`\b(?:em|on)\s+${DAY}/${MONTH}\b`, "gi")],
  ["date", new RegExp(String.raw`(?<![${Q}])\b\d{1,2}\s+de\s+(?:${MONTHS_PT})\s+de\s+\d{4}\b`, "gi")],
  ["date", new RegExp(String.raw`(?<![${Q}])\b(?:${MONTHS_EN})\s+\d{1,2},\s+\d{4}\b`, "g")],
  // A whole word: not a path or a file such as `CLAUDE.md` or `@anthropic-ai/claude-code`.
  ["agent", /(?<![\w@/.-])(?:claude|codex|chatgpt|copilot|openbot)(?![\w/-]|\.\w)/gi],
]

// A day the calendar has: `2026-02-30` is an example of a wrong date, not a date.
const onCalendar = (match: string): boolean => {
  const iso = /^(\d{4})-(\d\d)-(\d\d)$/.exec(match)
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(match)
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : br ? [br[3], br[2], br[1]] : []
  if (y === undefined || m === undefined || d === undefined) return true
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDate() === Number(d)
}

// Prefixes are letters and digits only (the config's schema), so they need no escaping.
const ticketPattern = (prefixes: ReadonlyArray<string>): RegExp | undefined =>
  prefixes.length === 0 ? undefined : new RegExp(String.raw`\b(?:${prefixes.join("|")})-\d+\b`, "g") // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp

// Each match once; a match inside an earlier one (`#12` of `PR #12`) is the same finding.
export const history = (text: string, ticketPrefixes: ReadonlyArray<string>): ReadonlyArray<readonly [Rule, string]> => {
  const ticket = ticketPattern(ticketPrefixes)
  const patterns: ReadonlyArray<readonly [Rule, RegExp]> = ticket === undefined ? HISTORY : [["ticket", ticket], ...HISTORY]
  const found: Array<{ readonly rule: Rule; readonly start: number; readonly end: number; readonly text: string }> = []
  for (const [rule, re] of patterns) {
    for (const m of text.matchAll(re)) {
      const start = m.index
      const end = start + m[0].length
      if (rule === "date" && !onCalendar(m[0])) continue
      if (!found.some((f) => start < f.end && f.start < end)) found.push({ rule, start, end, text: m[0] })
    }
  }
  return found.sort((a, b) => a.start - b.start).map((f) => [f.rule, f.text] as const)
}

// A line of a block comment with only `/*`, `/**` or `*/` on it: it holds no text, so it does not count.
const DELIMITER_ONLY = /^\s*(?:\/\*+|\*+\/)\s*$/

// The findings in one file's comments, given the lines the PR added or changed there.
export const judge = (
  file: string,
  language: Language,
  comments: ReadonlyArray<Comment>,
  added: ReadonlySet<number>,
  ticketPrefixes: ReadonlyArray<string>,
): ReadonlyArray<Finding> => {
  const out: Array<Finding> = []
  for (const block of blocks(comments)) {
    if (isLicence(block)) continue
    const judged = block.filter((c) => !isDirective(c, language))
    const lines = judged.flatMap((c) => c.lines.map((text, i) => ({ line: c.line + i, text })))
    if (!lines.some((l) => added.has(l.line))) continue
    const counted = new Set(lines.filter((l) => !DELIMITER_ONLY.test(l.text)).map((l) => l.line))
    if (counted.size > MAX_LINES) out.push({ file, line: lines[0]!.line, rule: "long-block", match: `${counted.size} linhas` })
    for (const l of lines) {
      if (!added.has(l.line)) continue
      for (const [rule, match] of history(l.text, ticketPrefixes)) out.push({ file, line: l.line, rule, match })
    }
  }
  return out
}
