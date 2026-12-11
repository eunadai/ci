export const CONFIG_PATH = ".github/limits.json"

const MEASURES = ["maxBytes", "maxLines"] as const
export type Measure = (typeof MEASURES)[number]
export type Caps = Readonly<Record<string, Readonly<Partial<Record<Measure, number>>>>>
export type Size = Readonly<Record<Measure, number>>

export type Finding =
  | { readonly kind: "over"; readonly path: string; readonly measure: Measure; readonly size: number; readonly cap: number }
  | { readonly kind: "raised"; readonly path: string; readonly measure: Measure; readonly from: number; readonly to: number }
  | { readonly kind: "removed"; readonly path: string; readonly measure: Measure; readonly from: number }

const isMeasure = (key: string): key is Measure => (MEASURES as ReadonlyArray<string>).includes(key)

export const parseCaps = (raw: string): Caps | string => {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return `${CONFIG_PATH} não é JSON`
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return `${CONFIG_PATH} deve ser um objeto de caminhos`
  for (const [path, caps] of Object.entries(value)) {
    if (typeof caps !== "object" || caps === null || Array.isArray(caps)) return `${path}: os tetos devem ser um objeto`
    for (const [key, cap] of Object.entries(caps)) {
      if (!isMeasure(key)) return `${path}: medida desconhecida «${key}»; use ${MEASURES.join(" ou ")}`
      if (!Number.isInteger(cap) || (cap as number) <= 0) return `${path}: ${key} deve ser um inteiro positivo`
    }
  }
  return value as Caps
}

export const sizeOf = (contents: ReadonlyArray<string>): Size => ({
  maxBytes: contents.reduce((sum, text) => sum + Buffer.byteLength(text), 0),
  maxLines: contents.reduce((sum, text) => sum + text.split("\n").filter((line) => line.trim() !== "").length, 0),
})

// A path that does not exist yet has no size and passes. Base caps only go down: raising or removing one is a finding.
export const judge = (caps: Caps, sizes: ReadonlyMap<string, Size>, base: Caps | undefined): ReadonlyArray<Finding> => {
  const findings: Array<Finding> = []
  for (const [path, measures] of Object.entries(caps)) {
    const size = sizes.get(path)
    for (const measure of MEASURES) {
      const cap = measures[measure]
      if (cap !== undefined && size !== undefined && size[measure] > cap) findings.push({ kind: "over", path, measure, size: size[measure], cap })
    }
  }
  for (const [path, measures] of Object.entries(base ?? {})) {
    for (const measure of MEASURES) {
      const from = measures[measure]
      if (from === undefined) continue
      const to = caps[path]?.[measure]
      if (to === undefined) findings.push({ kind: "removed", path, measure, from })
      else if (to > from) findings.push({ kind: "raised", path, measure, from, to })
    }
  }
  return findings
}

const UNIT: Record<Measure, string> = { maxBytes: "bytes", maxLines: "linhas" }

export const message = (f: Finding): string => {
  switch (f.kind) {
    case "over":
      return `${f.path}: ${f.size} ${UNIT[f.measure]}, acima do teto de ${f.cap}. Tire algo antes de acrescentar.`
    case "raised":
      return `${f.path}: o teto de ${UNIT[f.measure]} subiu de ${f.from} para ${f.to}. Teto só desce.`
    case "removed":
      return `${f.path}: o teto de ${UNIT[f.measure]} (${f.from}) foi apagado. Teto só desce.`
  }
}
