import { spawnSync } from "node:child_process"
import type { Comment } from "./scan.js"

const SCRIPT = `
import io, json, sys, tokenize
out = {}
for path, text in json.load(sys.stdin).items():
    try:
        found, code = [], False
        for t in tokenize.generate_tokens(io.StringIO(text).readline):
            if t.type == tokenize.COMMENT:
                found.append([t.start[0], t.string, t.line[:t.start[1]].strip() == "", not code])
            elif t.type not in (tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.ENCODING, tokenize.ENDMARKER):
                code = True
        out[path] = found
    except (tokenize.TokenError, SyntaxError) as e:
        out[path] = str(e)
json.dump(out, sys.stdout)
`

export const pythonComments = (
  files: ReadonlyMap<string, string>,
  python = "python3",
): ReadonlyMap<string, ReadonlyArray<Comment> | string> => {
  if (files.size === 0) return new Map()
  const r = spawnSync(python, ["-I", "-c", SCRIPT], {
    input: JSON.stringify(Object.fromEntries(files)),
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
  if (r.error !== undefined) throw new Error(`o ${python} não rodou (${r.error.message}); ele lê os comentários dos arquivos Python`)
  if (r.status !== 0) throw new Error(`o ${python} falhou: ${r.stderr.trim()}`)
  const parsed = JSON.parse(r.stdout) as Record<string, ReadonlyArray<readonly [number, string, boolean, boolean]> | string>
  return new Map(Object.entries(parsed).map(([path, v]) => [
    path,
    typeof v === "string" ? v : v.map(([line, text, standalone, beforeCode]) => ({ line, lines: [text], standalone, beforeCode })),
  ]))
}
