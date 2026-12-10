// Pure rules of the comments check, through `judge` on comments the real parsers read.
import { describe, expect, it } from "@effect/vitest"
import { pythonComments } from "../src/comments/python.js"
import { history, isGenerated, judge } from "../src/comments/rules.js"
import { type Comment, jsComments, languageOf } from "../src/comments/scan.js"

const lines = (text: string) => text.split("\n").length

// The findings as `rule match @line`; `added` defaults to every line of the file.
const check = (file: string, text: string, added?: ReadonlyArray<number>, prefixes: ReadonlyArray<string> = []) => {
  const language = languageOf(file)!
  const comments: ReadonlyArray<Comment> = language === "python"
    ? (pythonComments(new Map([[file, text]])).get(file) as ReadonlyArray<Comment>)
    : jsComments(text, language)
  const set = new Set(added ?? Array.from({ length: lines(text) }, (_, i) => i + 1))
  return judge(file, language, comments, set, prefixes).map((f) => `${f.rule} ${f.match} @${f.line}`)
}

const three = "// a\n// b\n// c"

describe("diretivas: nunca contam no bloco nem são julgadas", () => {
  // Each directive carries a date: judged, it would be a finding, and it would make the block 4 lines.
  it.each([
    "// @ts-expect-error 2026-11-05",
    "// @ts-ignore 2026-11-05",
    "// @ts-nocheck 2026-11-05",
    "// @ts-check 2026-11-05",
    "// eslint-disable-next-line no-console -- 2026-11-05",
    "/* eslint-disable 2026-11-05 */",
    "/* eslint no-console: off, 2026-11-05 */",
    "/* global foo, 2026-11-05 */",
    "// prettier-ignore 2026-11-05",
    "/* istanbul ignore next 2026-11-05 */",
    "/* v8 ignore next 2026-11-05 */",
    "/* c8 ignore next 2026-11-05 */",
    "// biome-ignore lint: 2026-11-05",
    '/// <reference types="node" /> 2026-11-05',
    "/* #__PURE__ 2026-11-05 */",
    "/** @jsx h 2026-11-05 */",
    '/* webpackChunkName: "2026-11-05" */',
    "//# sourceMappingURL=2026-11-05.map",
    "/** @vitest-environment node 2026-11-05 */",
    "/** @jest-environment node 2026-11-05 */",
    "// @refresh reset 2026-11-05",
    "// @flow 2026-11-05",
    "/** @format 2026-11-05 */",
    "/** @license MIT 2026-11-05 */",
    "#!/usr/bin/env node 2026-11-05",
  ])("%s", (directive) => {
    expect(check("a.ts", `${directive}\n${three}\nconst x = 1`)).toEqual([])
  })

  it.each([
    "#!/usr/bin/env python3 2026-11-05",
    "# -*- coding: utf-8 -*- 2026-11-05",
    "# type: ignore 2026-11-05",
    "# noqa: E501 2026-11-05",
    "# pragma: no cover 2026-11-05",
    "# fmt: off 2026-11-05",
    "# fmt: skip 2026-11-05",
    "# isort: skip_file 2026-11-05",
    "# pylint: disable=x 2026-11-05",
    "# mypy: ignore-errors 2026-11-05",
    "# pyright: basic 2026-11-05",
    "# ruff: noqa 2026-11-05",
  ])("%s", (directive) => {
    expect(check("a.py", `${directive}\n# a\n# b\n# c\nx = 1\n`)).toEqual([])
  })

  it("um bloco só de diretivas não é bloco; a palavra solta não é diretiva", () => {
    expect(check("a.ts", "// @ts-nocheck\n// eslint-disable-next-line\n// prettier-ignore\n// @ts-ignore\nx()")).toEqual([])
    expect(check("a.ts", `// global state is reset here\n${three}\nx()`)).toEqual(["long-block 4 linhas @1"])
  })
})

describe("tamanho do bloco", () => {
  const old5 = "// 1\n// 2\n// 3\n// 4\n// 5\nconst x = 1\nconst y = 2"
  it.each<[string, string, string, ReadonlyArray<number> | undefined, ReadonlyArray<string>]>([
    ["3 linhas passam", "a.ts", `${three}\nx()`, undefined, []],
    ["4 linhas reprovam", "a.ts", `${three}\n// d\nx()`, undefined, ["long-block 4 linhas @1"]],
    ["um bloco // de 4 linhas reprova", "a.ts", "// a\n// b\n// c\n// d\nx()", undefined, ["long-block 4 linhas @1"]],
    ["um JSDoc com 3 linhas de texto e os delimitadores sozinhos passa", "a.ts", "/**\n * a\n * b\n * c\n */\nx()", undefined, []],
    ["um JSDoc com 4 linhas de texto reprova", "a.ts", "/**\n * a\n * b\n * c\n * d\n */\nx()", undefined, ["long-block 4 linhas @1"]],
    ["o delimitador com texto conta: /** a, b, c */ passa", "a.ts", "/** a\n * b\n * c */\nx()", undefined, []],
    ["um bloco de 3 com a 4ª linha nova reprova", "a.ts", `${three}\n// d\nx()`, [4], ["long-block 4 linhas @1"]],
    ["um bloco velho e longo que ninguém tocou passa", "a.ts", old5, [7], []],
    ["mexer numa linha de um bloco velho e longo reprova", "a.ts", old5, [3], ["long-block 5 linhas @1"]],
    ["uma diretiva no meio não conta", "a.ts", "// a\n// b\n// eslint-disable-next-line\n// c\nx()", undefined, []],
    ["comentários no fim de linhas seguidas não são um bloco", "a.ts", "a() // 1\nb() // 2\nc() // 3\nd() // 4", undefined, []],
    ["um /* */ de várias linhas dentro do JSX conta todas", "a.tsx", "const v = <div>{/* a\n b\n c\n d */}</div>", undefined, ["long-block 4 linhas @1"]],
    ["o JSDoc que tipa um .js fica de fora", "a.js", "/**\n * Soma.\n * Arredonda.\n * @param {number} a\n * @returns {number}\n */\nfunction f(a) { return a }", undefined, []],
    ["o mesmo JSDoc num .ts é julgado", "a.ts", "/**\n * Soma.\n * Arredonda.\n * @param {number} a\n * @returns {number}\n */\nfunction f(a) { return a }", undefined, ["long-block 4 linhas @1"]],
    ["um cabeçalho de licença antes do código fica de fora", "a.ts", "// Copyright 2024 Fulano\n// Permission is hereby granted\n// to anyone\n// who asks\nx()", undefined, []],
    ["um /*! */ fica de fora", "a.ts", "x()\n/*!\n * lib\n * 2026-11-05\n */", undefined, []],
    ["um # de Python em bloco de 4 reprova", "a.py", "# a\n# b\n# c\n# d\nx = 1\n", undefined, ["long-block 4 linhas @1"]],
    ["a docstring de Python não é comentário", "a.py", 'def f():\n    """PES-1\n    a\n    b\n    c"""\n', undefined, []],
  ])("%s", (_, file, text, added, expected) => {
    expect(check(file, text, added, ["PES"])).toEqual(expected)
  })

  it("Python: um # dentro de string não é comentário; o comentário no fim da linha é", () => {
    expect(check("a.py", 'x = "# PES-2"  # PES-3\n', undefined, ["PES"])).toEqual(["ticket PES-3 @1"])
  })

  it("Python: o arquivo que o tokenizer não lê volta com o motivo", () => {
    expect(typeof pythonComments(new Map([["a.py", 'x = """aberto\n']])).get("a.py")).toBe("string")
  })

  it("história só nas linhas novas do comentário", () => {
    expect(check("a.ts", "// PES-1\n// PES-2\nx()", [2], ["PES"])).toEqual(["ticket PES-2 @2"])
    expect(check("a.ts", 'const s = "PES-1" // ok\nx()', undefined, ["PES"])).toEqual([])
  })

  it("@generated nas primeiras linhas marca o arquivo como gerado", () => {
    expect(isGenerated("// @generated by tool\nx()")).toBe(true)
    expect(isGenerated(`${"x()\n".repeat(10)}// @generated`)).toBe(false)
  })
})

describe("história", () => {
  it.each<[string, ReadonlyArray<string>]>([
    ["(PES-123)", ["ticket PES-123"]],
    ["pes-123, XPES-1, UTF-8, SHA-256, ISO-8601, ES-2022", []],
    ["PR #12, PR 12 e o PR 1c", ["pr PR #12", "pr PR 12", "pr PR 1c"]],
    ["pull request 7 e (#123), veja #45", ["pr pull request 7", "pr #123", "pr #45"]],
    ['#fff, #a1b2c3, #767676, #000, #!, a#1, &#123; e "#3"', []],
    ['entre aspas é exemplo: `PR 1c`, `PR #12`, "abc1234", `2026-12-10`', []],
    ["abc1234 e commit/0123456789abcdef0123456789abcdef01234567", ["commit abc1234", "commit 0123456789abcdef0123456789abcdef01234567"]],
    [`deadbeef, 1234567, 0xdeadbeef1, #a1b2c3d, ${"ab12".repeat(16)}`, []],
    ["2026-12-10, 10/12/2026, em 10/12, 3 de dezembro de 2026, December 3, 2026", [
      "date 2026-12-10", "date 10/12/2026", "date em 10/12", "date 3 de dezembro de 2026", "date December 3, 2026",
    ]],
    ["ISO-8601, 2026-02-30, «31 de outubro de 2027», 1/2", []],
    ["Claude, codex, ChatGPT, Copilot e OpenBot.", ["agent Claude", "agent codex", "agent ChatGPT", "agent Copilot", "agent OpenBot"]],
    ["claudette, CLAUDE.md, @anthropic-ai/claude-code", []],
  ])("%s", (text, expected) => {
    expect(history(text, ["PES"]).map(([rule, match]) => `${rule} ${match}`)).toEqual(expected)
  })

  it("sem prefixos no config, nenhum ticket", () => {
    expect(history("PES-123", [])).toEqual([])
  })
})
