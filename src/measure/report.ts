import type { FlowStats, PrStats, TicketStats } from "./rules.js"

export interface TeamMeasure {
  readonly rulesKb: number
  readonly agentsKb: number
  readonly skillsKb: number
  readonly skills: number
  readonly workflowLines: number
  readonly datedPatches: number
}

export interface RepoMeasure {
  readonly repo: string
  readonly error?: string
  readonly logic?: number
  readonly tests?: number
  readonly ratio?: number | null
  readonly largestTest?: { readonly path: string; readonly lines: number } | null
  readonly instructionsKb?: number
  readonly prs?: PrStats
}

export interface Measure {
  readonly date: string
  readonly since: string
  readonly team: TeamMeasure | { readonly error: string }
  readonly tickets: TicketStats | { readonly error: string }
  readonly flow?: FlowStats | { readonly error: string }
  readonly repos: ReadonlyArray<RepoMeasure>
}

const number = (value: number | null | undefined, digits = 0): string =>
  value === null || value === undefined ? "—" : value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })

const percent = (value: number | null | undefined): string => (value === null || value === undefined ? "—" : `${Math.round(value * 100)}%`)

// The change since the last measure, so the trend shows without opening two files.
const delta = (now: number | null | undefined, before: number | null | undefined, digits = 0): string => {
  if (now === null || now === undefined || before === null || before === undefined || now === before) return ""
  const sign = now > before ? "+" : "−"
  return ` (${sign}${number(Math.abs(now - before), digits)})`
}

const ok = <T extends object>(value: T | { readonly error: string }): value is T => !("error" in value)

export const renderReport = (now: Measure, before: Measure | undefined): string => {
  const lines = [`# Medida semanal: ${now.date}`, "", `PRs e tickets desde ${now.since}.${before ? ` Entre parênteses, a mudança desde ${before.date}.` : ""}`, ""]
  lines.push("## O que os agentes recebem", "")
  if (ok(now.team)) {
    const was = before && ok(before.team) ? before.team : undefined
    lines.push(
      "| Regras | `AGENTS.md` | Skills | Workflow dos grupos | Remendos datados |",
      "| -- | -- | -- | -- | -- |",
      `| ${now.team.rulesKb} KB${delta(now.team.rulesKb, was?.rulesKb)} | ${now.team.agentsKb} KB${delta(now.team.agentsKb, was?.agentsKb)} | ${now.team.skills} com ${now.team.skillsKb} KB${delta(now.team.skillsKb, was?.skillsKb)} | ${number(now.team.workflowLines)} linhas${delta(now.team.workflowLines, was?.workflowLines)} | ${now.team.datedPatches}${delta(now.team.datedPatches, was?.datedPatches)} |`,
    )
  } else lines.push(`Não deu para medir: ${now.team.error}`)
  lines.push("", "## Tickets assinados", "")
  if (ok(now.tickets)) {
    const was = before && ok(before.tickets) ? before.tickets : undefined
    lines.push(
      "| Tickets | Palavras (mediana) | Ditam teste |",
      "| -- | -- | -- |",
      `| ${now.tickets.signed} | ${number(now.tickets.wordsMedian)}${delta(now.tickets.wordsMedian, was?.wordsMedian)} | ${percent(now.tickets.dictatingShare)} |`,
    )
  } else lines.push(`Não deu para medir: ${now.tickets.error}`)
  if (now.flow !== undefined) {
    lines.push("", "## Tickets do fluxo", "")
    if (ok(now.flow)) {
      const was = before?.flow !== undefined && ok(before.flow) ? before.flow : undefined
      lines.push(
        "| Concluídos | Voltaram depois de prontos |",
        "| -- | -- |",
        `| ${now.flow.finished} | ${percent(now.flow.returnedShare)}${delta(now.flow.returnedShare === null ? null : Math.round(now.flow.returnedShare * 100), was?.returnedShare == null ? undefined : Math.round(was.returnedShare * 100))} |`,
      )
    } else lines.push(`Não deu para medir: ${now.flow.error}`)
  }
  lines.push(
    "",
    "## Repositórios",
    "",
    "| Repositório | Teste por lógica | Maior arquivo de teste | Instruções | PRs | Do aberto ao merge | Refeitos depois de abertos | Teste acima de 2× a lógica |",
    "| -- | -- | -- | -- | -- | -- | -- | -- |",
  )
  for (const repo of now.repos) {
    if (repo.error !== undefined) {
      lines.push(`| ${repo.repo} | não deu para medir: ${repo.error} | | | | | | |`)
      continue
    }
    const was = before?.repos.find((other) => other.repo === repo.repo && other.error === undefined)
    const largest = repo.largestTest ? `\`${repo.largestTest.path}\` (${number(repo.largestTest.lines)})` : "—"
    lines.push(
      `| ${repo.repo} | ${number(repo.ratio, 2)}${delta(repo.ratio, was?.ratio, 2)} | ${largest} | ${repo.instructionsKb} KB${delta(repo.instructionsKb, was?.instructionsKb)} | ${repo.prs?.merged ?? "—"} | ${repo.prs?.hoursToMerge == null ? "—" : `${number(repo.prs.hoursToMerge, 1)} h`} | ${percent(repo.prs?.reworkedShare)} | ${percent(repo.prs?.overTwiceTestsShare)} |`,
    )
  }
  return `${lines.join("\n")}\n`
}
