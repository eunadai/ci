// Pure: the copy the comments workflow writes (summary, annotations, status). pt-BR, and pinned by the
// tests: it is part of the contract.
import { escaparDado, escaparPropriedade } from "../comando.js"
import { type Finding, MAX_LINES, type Rule } from "./rules.js"

// A file the parser or the tokenizer could not read: its comments were not checked.
export interface Unreadable {
  readonly file: string
  readonly reason: string
}

export interface Result {
  readonly block: boolean
  readonly findings: ReadonlyArray<Finding>
  readonly unreadable: ReadonlyArray<Unreadable>
  // Why the check could not run (invalid config, no python3); undefined when it ran.
  readonly error: string | undefined
}

// Blocks only with `block`: then a finding, or a check that did not run, fails the run.
export const passed = (r: Result): boolean => !r.block || (r.findings.length === 0 && r.error === undefined)

const RULE: Record<Rule, string> = {
  "long-block": `bloco com mais de ${MAX_LINES} linhas`,
  ticket: "ticket",
  pr: "PR",
  commit: "commit",
  date: "data",
  agent: "agente",
}

const count = (n: number): string =>
  n === 0 ? "nenhum achado nos comentários novos" : n === 1 ? "1 achado nos comentários novos" : `${n} achados nos comentários novos`

// The verdict in one line: shared by the summary title and the status.
const sentence = (r: Result): string => {
  if (r.error !== undefined) return `não rodou: ${r.error}${r.block ? "" : " (só aviso)"}`
  return `${count(r.findings.length)}${!r.block && r.findings.length > 0 ? " (só aviso)" : ""}`
}

// The commit status description: GitHub caps it at 140 characters.
export const statusDescription = (r: Result): string => {
  const text = sentence(r)
  return text.length <= 140 ? text : `${text.slice(0, 139)}…`
}

const HOW_TO =
  `Um comentário explica só um porquê que o código não mostra, em até ${MAX_LINES} linhas, e nunca conta a história ` +
  "(ticket, PR, commit, data, pessoa ou agente): ela fica no commit e no PR. Precisou de mais linhas, troque nomes ou divida a função. " +
  "Um bug de terceiro vai com o link completo da issue."

const describe = (f: Finding): string =>
  f.rule === "long-block" ? `Bloco de ${f.match} (o máximo é ${MAX_LINES}).` : `«${f.match}» (${RULE[f.rule]}).`

// One annotation per finding, up to `max`; the summary lists the rest.
export const annotations = (r: Result, max = 50): ReadonlyArray<string> => {
  const level = r.block ? "error" : "warning"
  const lines = r.findings.slice(0, max).map((f) =>
    `::${level} file=${escaparPropriedade(f.file)},line=${f.line},title=${f.rule === "long-block" ? "Comentário longo" : "História no comentário"}::${
      escaparDado(`${describe(f)} ${HOW_TO}`)
    }`
  )
  if (r.error !== undefined) lines.push(`::${level} title=Comentários::${escaparDado(`não rodou: ${r.error}`)}`)
  for (const u of r.unreadable) {
    lines.push(`::warning file=${escaparPropriedade(u.file)},title=Comentários não conferidos::${escaparDado(`não consegui ler o arquivo: ${u.reason}`)}`)
  }
  return lines
}

const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ")

export const summary = (r: Result, max = 100): string => {
  const clean = r.findings.length === 0 && r.error === undefined
  const emoji = clean ? "✅" : passed(r) ? "⚠️" : "❌"
  const parts = [`${emoji} **Comentários:** ${sentence(r)}.`]
  if (r.findings.length > 0) {
    parts.push(
      [
        "| Regra | Trecho | Onde |",
        "|---|---|---|",
        ...r.findings.slice(0, max).map((f) =>
          `| ${RULE[f.rule]} | ${f.rule === "long-block" ? cell(f.match) : `\`${cell(f.match)}\``} | \`${cell(f.file)}:${f.line}\` |`
        ),
      ].join("\n"),
    )
    if (r.findings.length > max) parts.push(`… e mais ${r.findings.length - max}.`)
    parts.push(HOW_TO)
  }
  if (r.unreadable.length > 0) {
    parts.push(`⚠️ Arquivos que o check não conseguiu ler, e cujos comentários não conferiu: ${r.unreadable.map((u) => `\`${cell(u.file)}\``).join(", ")}.`)
  }
  return `${parts.join("\n\n")}\n`
}
