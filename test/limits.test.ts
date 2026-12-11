// Pure rule: what the caps check reports for each tree and change of caps.
import { describe, expect, it } from "@effect/vitest"
import { type Caps, judge, message, parseCaps, type Size, sizeOf } from "../src/limits/rules.js"

const caps: Caps = { "WORKFLOW.md": { maxBytes: 100 }, dispatcher: { maxLines: 10 } }
const size = (maxBytes: number, maxLines: number): Size => ({ maxBytes, maxLines })

describe("judge", () => {
  it.each([
    ["nothing exists yet", caps, {}, undefined, []],
    ["under every cap", caps, { "WORKFLOW.md": size(100, 1), dispatcher: size(999, 10) }, undefined, []],
    ["a file over its byte cap", caps, { "WORKFLOW.md": size(101, 1) }, undefined, ["WORKFLOW.md: 101 bytes, acima do teto de 100. Tire algo antes de acrescentar."]],
    ["a folder over its line cap", caps, { dispatcher: size(5, 11) }, undefined, ["dispatcher: 11 linhas, acima do teto de 10. Tire algo antes de acrescentar."]],
    ["the base has no caps yet", caps, {}, {}, []],
    ["a cap goes down", { ...caps, "WORKFLOW.md": { maxBytes: 50 } }, {}, caps, []],
    ["a cap goes up", { ...caps, dispatcher: { maxLines: 11 } }, {}, caps, ["dispatcher: o teto de linhas subiu de 10 para 11. Teto só desce."]],
    ["a cap is removed", { "WORKFLOW.md": { maxBytes: 100 } }, {}, caps, ["dispatcher: o teto de linhas (10) foi apagado. Teto só desce."]],
    ["a new cap is added", { ...caps, "a.md": { maxBytes: 5 } }, {}, caps, []],
  ] as const)("%s", (_, now, sizes, base, expected) => {
    expect(judge(now, new Map(Object.entries(sizes)), base).map(message)).toEqual(expected)
  })
})

describe("parseCaps", () => {
  it.each([
    ['{"a.md":{"maxBytes":5}}', { "a.md": { maxBytes: 5 } }],
    ["not json", ".github/limits.json não é JSON"],
    ["[]", ".github/limits.json deve ser um objeto de caminhos"],
    ['{"a.md":5}', "a.md: os tetos devem ser um objeto"],
    ['{"a.md":{"maxWords":5}}', "a.md: medida desconhecida «maxWords»; use maxBytes ou maxLines"],
    ['{"a.md":{"maxBytes":0}}', "a.md: maxBytes deve ser um inteiro positivo"],
    ['{"a.md":{"maxBytes":1.5}}', "a.md: maxBytes deve ser um inteiro positivo"],
  ])("%s", (raw, expected) => {
    expect(parseCaps(raw)).toEqual(expected)
  })
})

it("sizeOf counts UTF-8 bytes and non-blank lines across files", () => {
  expect(sizeOf(["ação\n\n  \nb\n", "c"])).toEqual({ maxBytes: 14, maxLines: 3 })
})
