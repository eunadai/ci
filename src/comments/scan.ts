// Pure: the comments of a JS/TS file, from a real parser (Babel), so a `//` inside a string, a regex
// or a template is never taken for one. Python files are read by Python's own tokenizer (python.ts),
// into the same shape.
import { parse, type ParserPlugin } from "@babel/parser"

export interface Comment {
  // The first line, 1-based.
  readonly line: number
  // The comment's text on each of its lines, delimiters included.
  readonly lines: ReadonlyArray<string>
  // Only whitespace before it on its first line: it can join the comments on the lines around it.
  readonly standalone: boolean
  // No code before it in the file: a licence header can only be here.
  readonly beforeCode: boolean
}

export type Language = "js" | "ts" | "tsx" | "python"

export const languageOf = (file: string): Language | undefined => {
  if (/\.(?:js|jsx|mjs|cjs)$/.test(file)) return "js"
  if (/\.(?:ts|mts|cts)$/.test(file)) return "ts"
  if (file.endsWith(".tsx")) return "tsx"
  if (/\.pyi?$/.test(file)) return "python"
  return undefined
}

// `.ts` has no JSX: `<T>x` is a type assertion there. A `.js` file may hold JSX or Flow.
const PLUGINS: Record<Exclude<Language, "python">, ReadonlyArray<ReadonlyArray<ParserPlugin>>> = {
  js: [["jsx", "decorators"], ["jsx", "flow", "decorators"]],
  ts: [["typescript", "decorators"]],
  tsx: [["typescript", "jsx", "decorators"]],
}

export class Unparsable extends Error {}

const parseAny = (text: string, language: Exclude<Language, "python">) => {
  let last: unknown
  for (const plugins of PLUGINS[language]) {
    try {
      return parse(text, { sourceType: "unambiguous", errorRecovery: true, plugins: [...plugins] })
    } catch (e) {
      last = e
    }
  }
  throw new Unparsable(last instanceof Error ? last.message : String(last))
}

// Throws Unparsable when even Babel's error recovery gives up.
export const jsComments = (text: string, language: Exclude<Language, "python">): ReadonlyArray<Comment> => {
  const ast = parseAny(text, language)
  const firstCode = Math.min(
    ...[ast.program.body[0]?.start, ast.program.directives[0]?.start].map((s) => s ?? Number.POSITIVE_INFINITY),
  )
  return (ast.comments ?? []).map((c) => {
    const start = c.start ?? 0
    const lineStart = text.lastIndexOf("\n", start - 1) + 1
    return {
      line: c.loc?.start.line ?? 1,
      lines: text.slice(start, c.end ?? start).split("\n").map((l) => l.replace(/\r$/, "")),
      standalone: text.slice(lineStart, start).trim() === "",
      beforeCode: start < firstCode,
    }
  })
}
