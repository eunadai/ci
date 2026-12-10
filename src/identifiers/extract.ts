import { casaAlgum } from "../glob.js"

export interface Occurrence {
  readonly identifier: string
  readonly words: ReadonlyArray<string>
  readonly file: string
  readonly line: number
}

export const CONFIG_PATH = ".github/identifiers.json"

// The allowlist is ignored too, or a PR that adds words to it would flag those very words.
export const DEFAULT_IGNORE: ReadonlyArray<string> = [
  CONFIG_PATH,
  "docs/**",
  "**/*.{md,mdx,txt,rst,adoc}",
  "**/{CHANGELOG,LICENSE,NOTICE}*",
  ".changeset/**",
  "**/{locales,locale,i18n,lang,translations,messages}/**",
  "**/*.{po,pot,xliff,xlf,strings,stringsdict,arb}",
  "**/{package-lock.json,npm-shrinkwrap.json,pnpm-lock.yaml,yarn.lock,bun.lock,bun.lockb}",
  "**/*.lock",
  "**/{dist,build,out,coverage,vendor,node_modules,generated,__generated__}/**",
  "**/*.{min.js,min.css,map,snap,svg,csv,tsv}",
  "**/*.generated.*",
]

export const DEFAULT_WORDS: ReadonlyArray<string> = ["cpf", "cnpj", "cep", "pix", "boleto", "nfe", "nfse"]

// cspell never reports shorter words.
export const MIN_WORD_LENGTH = 4

export interface BaseHit {
  readonly identifier: string
  readonly file: string
}

export const ignored = (ignore: ReadonlyArray<string>): ((path: string) => boolean) =>
  casaAlgum([...DEFAULT_IGNORE, ...ignore])

// A grep over a big data file is slow, and its hits are not code.
export const LEGACY_IGNORE: ReadonlyArray<string> = ["**/*.{xml,db}", "**/assets/db/**"]

export const legacyIgnore = (ignore: ReadonlyArray<string>): ReadonlyArray<string> =>
  [...DEFAULT_IGNORE, ...ignore, ...LEGACY_IGNORE]

// Git pathspecs have no braces, so they are expanded here, exactly as `globParaRegex` reads them.
export const expandBraces = (glob: string): ReadonlyArray<string> => {
  let out = [""]
  let alternatives: Array<string> | undefined
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!
    if (alternatives === undefined && c === "{" && glob.indexOf("}", i + 1) !== -1) alternatives = [""]
    else if (alternatives !== undefined && c === "}") {
      const alts = alternatives
      out = out.flatMap((p) => alts.map((a) => p + a))
      alternatives = undefined
    } else if (alternatives !== undefined && c === ",") alternatives.push("")
    else if (alternatives !== undefined) alternatives[alternatives.length - 1] += c
    else out = out.map((p) => p + c)
  }
  return out
}

// Whether the glob can match a relative path with no empty, `.` or `..` folder and no NUL.
// `ends`: what the path so far can end in. Inside braces, `before` is where each alternative
// starts and `alternatives` where the finished ones end.
type End = "start" | "slash" | "dot" | "dots" | "name"
const matchesSomePath = (glob: string): boolean => {
  let ends = new Set<End>(["start"])
  let before: Set<End> | undefined
  let alternatives = new Set<End>()
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!
    if (c === "*" && glob[i + 1] === "*" && glob[i + 2] === "/") {
      if (ends.size > 0) ends.add("slash")
      i += 2
      continue
    }
    if (c === "*" && glob[i + 1] === "*") i += 1
    if (c === "{" && before === undefined && glob.indexOf("}", i + 1) !== -1) {
      before = ends
      alternatives = new Set()
      ends = new Set(before)
      continue
    }
    if ((c === "," || c === "}") && before !== undefined) {
      alternatives = new Set([...alternatives, ...ends])
      ends = c === "," ? new Set(before) : alternatives
      if (c === "}") before = undefined
      continue
    }
    const next = new Set<End>()
    for (const e of ends) {
      if (c === "\0") continue
      if (c === "/") {
        if (e === "name") next.add("slash")
      } else if (c === ".") next.add(e === "start" || e === "slash" ? "dot" : e === "dot" ? "dots" : "name")
      else next.add("name")
    }
    ends = next
  }
  return ends.has("name")
}

export const deadGlobs = (globs: ReadonlyArray<string>): ReadonlyArray<string> =>
  [...new Set(globs)].filter((g) => !matchesSomePath(g))

const escapeGlob = (s: string): string => s.replace(/[[\]\\]/g, "\\$&")

// Git also reads a literal pathspec as a folder; escaping its last character (`li\b`) makes it
// match the whole path only. Globs git would reject or rewrite (`a//b`) are left out, which is
// safe: excluding is only a shortcut, since the hits are still filtered by `legacyIgnore`.
export const excludePathspecs = (globs: ReadonlyArray<string>): ReadonlyArray<string> =>
  [...new Set(globs.flatMap(expandBraces))]
    .filter((g) => !g.includes("\0") && !g.split("/").some((s) => s === "" || s === "." || s === ".."))
    .map((g) => {
      if (/[*?]/.test(g)) return `:(exclude,glob)${escapeGlob(g)}`
      const chars = [...g]
      return `:(exclude,glob)${escapeGlob(chars.slice(0, -1).join(""))}\\${chars.at(-1)}`
    })

// Lines are `<rev>:<path>:<identifier>`: the path may hold colons, the identifier never does.
export const parseGrep = (output: string, rev: string): ReadonlyArray<BaseHit> =>
  output.split("\n").filter((l) => l.startsWith(`${rev}:`)).map((l) => {
    const rest = l.slice(rev.length + 1)
    const i = rest.lastIndexOf(":")
    return { identifier: rest.slice(i + 1), file: rest.slice(0, i) }
  }).filter((h) => h.identifier !== "" && h.file !== "")

export interface AddedLine {
  readonly file: string
  readonly line: number
  readonly text: string
}

// `old`/`new` count the lines left in a hunk, so an added line starting with "++ " is not a header.
export const parseDiff = (diff: string): { readonly lines: ReadonlyArray<AddedLine>; readonly newFiles: ReadonlyArray<string> } => {
  const lines: Array<AddedLine> = []
  const newFiles: Array<string> = []
  let file = ""
  let created = false
  let old = 0
  let added = 0
  let n = 0
  for (const raw of diff.split("\n")) {
    if (old > 0 || added > 0) {
      if (raw.startsWith("-")) old--
      else if (raw.startsWith("+")) {
        if (file !== "") lines.push({ file, line: n, text: raw.slice(1) })
        n++
        added--
      }
      continue
    }
    if (raw.startsWith("diff --git ")) created = false
    else if (raw.startsWith("new file mode") || raw.startsWith("rename to ")) created = true
    else if (raw.startsWith("+++ ")) {
      file = raw === "+++ /dev/null" ? "" : raw.slice(6)
      if (created && file !== "") newFiles.push(file)
    } else if (raw.startsWith("@@ ")) {
      const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
      if (m) {
        old = m[1] === undefined ? 1 : Number(m[1])
        n = Number(m[2])
        added = m[3] === undefined ? 1 : Number(m[3])
      }
    }
  }
  return { lines, newFiles }
}

type Block = "" | "*/" | "-->" | '"""' | "'''"

const OPENERS: ReadonlyArray<readonly [string, Block]> = [["/*", "*/"], ["<!--", "-->"], ['"""', '"""'], ["'''", "'''"]]

// A string with whitespace is prose; one without is a key, route or event name, and is checked.
export const code = (text: string, block: Block): { readonly text: string; readonly block: Block } => {
  let out = ""
  let open = block
  let i = 0
  while (i < text.length) {
    if (open !== "") {
      const j = text.indexOf(open, i)
      if (j === -1) return { text: out, block: open }
      i = j + open.length
      open = ""
      out += " "
      continue
    }
    const opener = OPENERS.find(([o]) => text.startsWith(o, i))
    const c = text[i]!
    if (opener) {
      open = opener[1]
      i += opener[0].length
    } else if (text.startsWith("//", i) || /^(?:#|--\s)/.test(text.slice(i)) && (i === 0 || /\s/.test(text[i - 1]!))) {
      return { text: out, block: "" }
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1
      const inner = text.slice(i + 1, j)
      out += /\s/.test(inner) ? " " : ` ${inner} `
      i = j + 1
    } else {
      out += c
      i++
    }
  }
  return { text: out, block: open }
}

export const splitWords = (identifier: string): ReadonlyArray<string> =>
  identifier
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}]+/u)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length >= MIN_WORD_LENGTH)

const YAML = /\.ya?ml$/
const YAML_PROSE = /^(\s*(?:-\s+)?[\w.-]+:\s+)(?![|>"'])(.*\s.*)$/

const YAML_LABEL = /^(\s*(?:-\s+)?(?:name|title|description|summary):\s+)(?![|>]).*$/

export const yamlCode = (text: string): string =>
  text
    .replace(YAML_LABEL, "$1")
    .replace(YAML_PROSE, (_, key: string, value: string) => value.includes("${{") ? `${key}${value}` : key)

const IDENTIFIER = /[\p{L}_$][\p{L}\p{N}_$]*(?:-[\p{L}\p{N}_$]+)*/gu

export const occurrences = (diff: string, ignore: ReadonlyArray<string>): ReadonlyArray<Occurrence> => {
  const skip = ignored(ignore)
  const { lines, newFiles } = parseDiff(diff)
  const seen = new Map<string, Occurrence>()
  const add = (identifier: string, file: string, line: number) => {
    if (seen.has(identifier)) return
    const words = splitWords(identifier)
    if (words.length > 0) seen.set(identifier, { identifier, words, file, line })
  }
  for (const f of newFiles) {
    if (skip(f)) continue
    for (const segment of f.split("/")) add(segment.replace(/\..*$/, ""), f, 1)
  }
  let file = ""
  let prev = -1
  let block: Block = ""
  for (const l of lines) {
    if (skip(l.file)) continue
    if (l.file !== file || l.line !== prev + 1) block = ""
    file = l.file
    prev = l.line
    const c = code(YAML.test(l.file) ? yamlCode(l.text) : l.text, block)
    block = c.block
    for (const m of c.text.matchAll(IDENTIFIER)) add(m[0], l.file, l.line)
  }
  return [...seen.values()]
}

export const normalize = (w: string): string => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
