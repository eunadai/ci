import { escaparDado, escaparPropriedade } from "../comando.js"
import { CONFIG_PATH } from "./extract.js"

export { CONFIG_PATH }

export interface Finding {
  readonly identifier: string
  readonly words: ReadonlyArray<string>
  readonly file: string
  readonly line: number
}

export interface Result {
  readonly block: boolean
  readonly findings: ReadonlyArray<Finding>
  readonly legacy: number
  readonly error: string | undefined
  readonly deadIgnore: ReadonlyArray<string>
}

export const passed = (r: Result): boolean => !r.block || (r.findings.length === 0 && r.error === undefined)

const count = (n: number): string =>
  n === 0
    ? "nenhum identificador novo em português"
    : n === 1
    ? "1 identificador novo em português"
    : `${n} identificadores novos em português`

const sentence = (r: Result): string => {
  if (r.error !== undefined) return `não rodou: ${r.error}${r.block ? "" : " (só aviso)"}`
  return `${count(r.findings.length)}${!r.block && r.findings.length > 0 ? " (só aviso)" : ""}`
}

// GitHub caps a commit status description at 140 characters.
export const statusDescription = (r: Result): string => {
  const text = sentence(r)
  return text.length <= 140 ? text : `${text.slice(0, 139)}…`
}

const HOW_TO =
  `Use um nome em inglês. Se é um termo do domínio sem tradução, ponha a palavra em \`words\` no \`${CONFIG_PATH}\`; ` +
  "se é texto para o usuário, ele vai no arquivo de i18n."

const DEAD_HOW_TO =
  "Um glob casa com o caminho inteiro a partir da raiz, sem `/` no começo ou no fim e sem pasta vazia, `.` ou `..`. " +
  "Para uma pasta, use `pasta/**`."

export const annotations = (r: Result, max = 50): ReadonlyArray<string> => {
  const level = r.block ? "error" : "warning"
  const lines = r.findings.slice(0, max).map((f) =>
    `::${level} file=${escaparPropriedade(f.file)},line=${f.line},title=Identificador em português::${
      escaparDado(`«${f.identifier}»: ${f.words.join(", ")}. ${HOW_TO}`)
    }`
  )
  if (r.error !== undefined) lines.push(`::${level} title=Identificadores::${escaparDado(`não rodou: ${r.error}`)}`)
  for (const g of r.deadIgnore) {
    lines.push(`::warning title=Glob do ignore sem efeito::${
      escaparDado(`O glob ${JSON.stringify(g)} do \`ignore\` do \`${CONFIG_PATH}\` nunca casa com um caminho, então não ignora nada. ${DEAD_HOW_TO}`)
    }`)
  }
  return lines
}

const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ")

export const summary = (r: Result, max = 100): string => {
  const clean = r.findings.length === 0 && r.error === undefined
  const emoji = clean ? "✅" : passed(r) ? "⚠️" : "❌"
  const parts = [`${emoji} **Identificadores em inglês:** ${sentence(r)}.`]
  if (r.findings.length > 0) {
    parts.push(
      [
        "| Identificador | Palavras em português | Onde |",
        "|---|---|---|",
        ...r.findings.slice(0, max).map((f) => `| \`${cell(f.identifier)}\` | ${cell(f.words.join(", "))} | \`${cell(f.file)}:${f.line}\` |`),
      ].join("\n"),
    )
    if (r.findings.length > max) parts.push(`… e mais ${r.findings.length - max}.`)
    parts.push(HOW_TO)
  }
  if (r.legacy > 0) {
    parts.push(
      r.legacy === 1
        ? "1 identificador em português que já existe na base não conta (código legado)."
        : `${r.legacy} identificadores em português que já existem na base não contam (código legado).`,
    )
  }
  if (r.deadIgnore.length > 0) {
    parts.push(
      `⚠️ O \`ignore\` do \`${CONFIG_PATH}\` tem globs que nunca casam com um caminho e não ignoram nada: ${
        r.deadIgnore.map((g) => `\`${cell(JSON.stringify(g))}\``).join(", ")
      }. ${DEAD_HOW_TO}`,
    )
  }
  return `${parts.join("\n\n")}\n`
}
