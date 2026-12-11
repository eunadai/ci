// Gerado por esbuild.mjs a partir de src/. Não edite à mão.

// src/measure/main.ts
import { mkdirSync, mkdtempSync, readdirSync, readFileSync as readFileSync2, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as join2 } from "node:path";

// src/measure/collect.ts
import { execFile } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

// src/glob.ts
var globParaRegex = (glob) => {
  let re = "";
  let emChaves = false;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "{" && !emChaves && glob.indexOf("}", i + 1) !== -1) {
      re += "(?:";
      emChaves = true;
    } else if (c === "}" && emChaves) {
      re += ")";
      emChaves = false;
    } else if (c === "," && emChaves) re += "|";
    else re += c.replace(/[.+^$(){}|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
};
var casaAlgum = (globs) => {
  const regexes = globs.map(globParaRegex);
  return (caminho) => regexes.some((re) => re.test(caminho));
};

// src/measure/rules.ts
var classifier = (config2) => {
  const isTest = casaAlgum(config2.testGlobs);
  const isSkipped = casaAlgum(config2.skipGlobs);
  const extensions = new Set(config2.codeExtensions);
  return (path) => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const dot = name.lastIndexOf(".");
    if (dot <= 0 || !extensions.has(name.slice(dot)) || isSkipped(path)) return "other";
    return isTest(path) ? "test" : "logic";
  };
};
var nonBlankLines = (text) => text.split("\n").filter((line) => line.trim() !== "").length;
var median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
var share = (count, total) => total === 0 ? null : Math.round(count / total * 100) / 100;
var prStats = (prs, kindOf) => {
  let reworked = 0;
  let heavy = 0;
  const hours = [];
  for (const pr of prs) {
    const opened = Date.parse(pr.createdAt);
    hours.push((Date.parse(pr.mergedAt) - opened) / 36e5);
    if (pr.commitDates.some((date2) => Date.parse(date2) > opened)) reworked++;
    let tests = 0;
    let logic = 0;
    for (const file of pr.files) {
      const kind = kindOf(file.path);
      if (kind === "test") tests += file.additions;
      else if (kind === "logic") logic += file.additions;
    }
    if (logic > 0 && tests > 2 * logic) heavy++;
  }
  const middle = median(hours);
  return {
    merged: prs.length,
    hoursToMerge: middle === null ? null : Math.round(middle * 10) / 10,
    reworkedShare: share(reworked, prs.length),
    overTwiceTestsShare: share(heavy, prs.length)
  };
};
var ticketStats = (descriptions, dictatesTests) => {
  const patterns = dictatesTests.map((pattern) => new RegExp(pattern, "imu"));
  const dictating = descriptions.filter((text) => patterns.some((pattern) => pattern.test(text))).length;
  return {
    signed: descriptions.length,
    wordsMedian: median(descriptions.map((text) => text.split(/\s+/u).filter(Boolean).length)),
    dictatingShare: share(dictating, descriptions.length)
  };
};
var flowStats = (histories, ready2, working2) => {
  const returned = histories.filter((history) => history.some((move) => move.to === working2 && move.from !== null && ready2.includes(move.from))).length;
  return { finished: histories.length, returnedShare: share(returned, histories.length) };
};
var datedPatches = (text, pattern) => text.match(new RegExp(pattern, "gu"))?.length ?? 0;

// src/measure/collect.ts
var exec = promisify(execFile);
var tokenFor = (repo, env2) => {
  const owner = repo.split("/")[0].toUpperCase().replace(/[^A-Z0-9]/g, "_");
  return env2[`MEASURE_GITHUB_TOKEN_${owner}`] || env2.MEASURE_GITHUB_TOKEN || "";
};
var cloneShallow = async (repo, token, dir) => {
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  await exec("git", ["clone", "--quiet", "--depth", "1", `https://github.com/${repo}.git`, dir], {
    env: { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`, GIT_TERMINAL_PROMPT: "0" }
  });
};
var trackedFiles = async (dir) => (await exec("git", ["-C", dir, "ls-files", "-z"], { maxBuffer: 64 * 1024 * 1024 })).stdout.split("\0").filter(Boolean);
var kilobytes = (dir, files) => Math.round(files.reduce((sum, file) => sum + statSync(join(dir, file)).size, 0) / 1024);
var repoSnapshot = async (dir, config2) => {
  const kindOf = classifier(config2);
  const isInstruction = casaAlgum(config2.instructionGlobs);
  const files = await trackedFiles(dir);
  let logic = 0;
  let tests = 0;
  let largestTest = null;
  for (const path of files) {
    const kind = kindOf(path);
    if (kind === "other") continue;
    const lines = nonBlankLines(readFileSync(join(dir, path), "utf8"));
    if (kind === "logic") logic += lines;
    else {
      tests += lines;
      if (!largestTest || lines > largestTest.lines) largestTest = { path, lines };
    }
  }
  return {
    logic,
    tests,
    ratio: logic === 0 ? null : Math.round(tests / logic * 100) / 100,
    largestTest,
    instructionsKb: kilobytes(dir, files.filter(isInstruction))
  };
};
var teamSnapshot = async (dir, config2) => {
  const files = await trackedFiles(dir);
  const pick = (glob) => files.filter((file) => globParaRegex(glob).test(file));
  const [rules, agents, skills] = [pick(config2.team.rules), pick(config2.team.agents), pick(config2.team.skills)];
  const skillsPrefix = config2.team.skills.slice(0, config2.team.skills.indexOf("*"));
  return {
    rulesKb: kilobytes(dir, rules),
    agentsKb: kilobytes(dir, agents),
    skillsKb: kilobytes(dir, skills),
    skills: new Set(skills.map((file) => file.slice(skillsPrefix.length).split("/")[0])).size,
    workflowLines: readFileSync(join(dir, config2.team.workflow), "utf8").split("\n").length,
    datedPatches: [...rules, ...agents].reduce((sum, file) => sum + datedPatches(readFileSync(join(dir, file), "utf8"), config2.team.datedPatch), 0)
  };
};
var graphql = async (url, authorization, query, variables) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization, "User-Agent": "eunadai-ci-measure" },
    body: JSON.stringify({ query, variables })
  });
  const body = await response.json();
  if (!response.ok || body.errors?.length) throw new Error(`${response.status} ${body.errors?.map((error) => error.message).join("; ") ?? ""}`.trim());
  return body.data;
};
var PRS = `query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 50, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { ... on PullRequest { createdAt mergedAt
    commits(first: 100) { nodes { commit { committedDate } } }
    files(first: 100) { nodes { path additions } } } } } }`;
var mergedPrs = async (repo, since2, token) => {
  const prs = [];
  let after = null;
  do {
    const data = await graphql("https://api.github.com/graphql", `Bearer ${token}`, PRS, { q: `repo:${repo} is:pr is:merged merged:>=${since2}`, after });
    for (const node of data.search.nodes) {
      if (!node?.mergedAt) continue;
      prs.push({
        createdAt: node.createdAt,
        mergedAt: node.mergedAt,
        commitDates: node.commits.nodes.map((commit) => commit.commit.committedDate),
        files: node.files?.nodes ?? []
      });
    }
    after = data.search.pageInfo.hasNextPage ? data.search.pageInfo.endCursor : null;
  } while (after);
  return prs;
};
var TICKETS = `query($filter: IssueFilter, $after: String) { issues(first: 100, after: $after, filter: $filter) {
  pageInfo { hasNextPage endCursor } nodes { description } } }`;
var signedTickets = async (since2, apiKey, config2) => {
  const filter = { team: { key: { eq: config2.tickets.team } }, labels: { name: { eq: config2.tickets.signedLabel } }, createdAt: { gte: since2 } };
  const descriptions = [];
  let after = null;
  do {
    const data = await graphql("https://api.linear.app/graphql", apiKey, TICKETS, { filter, after });
    descriptions.push(...data.issues.nodes.map((issue) => issue.description ?? ""));
    after = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null;
  } while (after);
  return descriptions;
};
var FINISHED = `query($filter: IssueFilter, $after: String) { issues(first: 50, after: $after, filter: $filter) {
  pageInfo { hasNextPage endCursor } nodes { history(first: 100) { nodes { fromState { name } toState { name } } } } } }`;
var finishedTickets = async (since2, apiKey, config2) => {
  const filter = { team: { key: { eq: config2.tickets.team } }, completedAt: { gte: since2 } };
  const histories = [];
  let after = null;
  do {
    const data = await graphql("https://api.linear.app/graphql", apiKey, FINISHED, { filter, after });
    for (const issue of data.issues.nodes) {
      histories.push(issue.history.nodes.map((move) => ({ from: move.fromState?.name ?? null, to: move.toState?.name ?? null })));
    }
    after = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null;
  } while (after);
  return histories;
};

// src/measure/report.ts
var number = (value, digits = 0) => value === null || value === void 0 ? "\u2014" : value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
var percent = (value) => value === null || value === void 0 ? "\u2014" : `${Math.round(value * 100)}%`;
var delta = (now, before2, digits = 0) => {
  if (now === null || now === void 0 || before2 === null || before2 === void 0 || now === before2) return "";
  const sign = now > before2 ? "+" : "\u2212";
  return ` (${sign}${number(Math.abs(now - before2), digits)})`;
};
var ok = (value) => !("error" in value);
var renderReport = (now, before2) => {
  const lines = [`# Medida semanal: ${now.date}`, "", `PRs e tickets desde ${now.since}.${before2 ? ` Entre par\xEAnteses, a mudan\xE7a desde ${before2.date}.` : ""}`, ""];
  lines.push("## O que os agentes recebem", "");
  if (ok(now.team)) {
    const was = before2 && ok(before2.team) ? before2.team : void 0;
    lines.push(
      "| Regras | `AGENTS.md` | Skills | Workflow dos grupos | Remendos datados |",
      "| -- | -- | -- | -- | -- |",
      `| ${now.team.rulesKb} KB${delta(now.team.rulesKb, was?.rulesKb)} | ${now.team.agentsKb} KB${delta(now.team.agentsKb, was?.agentsKb)} | ${now.team.skills} com ${now.team.skillsKb} KB${delta(now.team.skillsKb, was?.skillsKb)} | ${number(now.team.workflowLines)} linhas${delta(now.team.workflowLines, was?.workflowLines)} | ${now.team.datedPatches}${delta(now.team.datedPatches, was?.datedPatches)} |`
    );
  } else lines.push(`N\xE3o deu para medir: ${now.team.error}`);
  lines.push("", "## Tickets assinados", "");
  if (ok(now.tickets)) {
    const was = before2 && ok(before2.tickets) ? before2.tickets : void 0;
    lines.push(
      "| Tickets | Palavras (mediana) | Ditam teste |",
      "| -- | -- | -- |",
      `| ${now.tickets.signed} | ${number(now.tickets.wordsMedian)}${delta(now.tickets.wordsMedian, was?.wordsMedian)} | ${percent(now.tickets.dictatingShare)} |`
    );
  } else lines.push(`N\xE3o deu para medir: ${now.tickets.error}`);
  if (now.flow !== void 0) {
    lines.push("", "## Tickets do fluxo", "");
    if (ok(now.flow)) {
      const was = before2?.flow !== void 0 && ok(before2.flow) ? before2.flow : void 0;
      lines.push(
        "| Conclu\xEDdos | Voltaram depois de prontos |",
        "| -- | -- |",
        `| ${now.flow.finished} | ${percent(now.flow.returnedShare)}${delta(now.flow.returnedShare === null ? null : Math.round(now.flow.returnedShare * 100), was?.returnedShare == null ? void 0 : Math.round(was.returnedShare * 100))} |`
      );
    } else lines.push(`N\xE3o deu para medir: ${now.flow.error}`);
  }
  lines.push(
    "",
    "## Reposit\xF3rios",
    "",
    "| Reposit\xF3rio | Teste por l\xF3gica | Maior arquivo de teste | Instru\xE7\xF5es | PRs | Do aberto ao merge | Refeitos depois de abertos | Teste acima de 2\xD7 a l\xF3gica |",
    "| -- | -- | -- | -- | -- | -- | -- | -- |"
  );
  for (const repo of now.repos) {
    if (repo.error !== void 0) {
      lines.push(`| ${repo.repo} | n\xE3o deu para medir: ${repo.error} | | | | | | |`);
      continue;
    }
    const was = before2?.repos.find((other) => other.repo === repo.repo && other.error === void 0);
    const largest = repo.largestTest ? `\`${repo.largestTest.path}\` (${number(repo.largestTest.lines)})` : "\u2014";
    lines.push(
      `| ${repo.repo} | ${number(repo.ratio, 2)}${delta(repo.ratio, was?.ratio, 2)} | ${largest} | ${repo.instructionsKb} KB${delta(repo.instructionsKb, was?.instructionsKb)} | ${repo.prs?.merged ?? "\u2014"} | ${repo.prs?.hoursToMerge == null ? "\u2014" : `${number(repo.prs.hoursToMerge, 1)} h`} | ${percent(repo.prs?.reworkedShare)} | ${percent(repo.prs?.overTwiceTestsShare)} |`
    );
  }
  return `${lines.join("\n")}
`;
};

// src/measure/main.ts
var env = process.env;
var config = JSON.parse(readFileSync2(env.MEASURE_CONFIG ?? "measure.json", "utf8"));
var out = env.OUT_DIR ?? "measures";
var days = Number(env.MEASURE_DAYS ?? "7");
var date = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
var since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
mkdirSync(out, { recursive: true });
var work = mkdtempSync(join2(tmpdir(), "measure-"));
var secrets = Object.entries(env).filter(([name, value]) => /TOKEN|KEY/.test(name) && value && value.length >= 8).map(([, value]) => value);
var failure = (error) => {
  let text = (error instanceof Error ? error.message : String(error)).split("\n")[0].slice(0, 200);
  for (const secret of secrets) text = text.replaceAll(secret, "***");
  return text;
};
var clones = /* @__PURE__ */ new Map();
var cloned = (repo) => {
  const dir = join2(work, repo.replace("/", "__"));
  const clone = clones.get(repo) ?? cloneShallow(repo, tokenFor(repo, env), dir).then(() => dir);
  clones.set(repo, clone);
  return clone;
};
var team = await cloned(config.team.repo).then((dir) => teamSnapshot(dir, config)).catch((error) => ({ error: failure(error) }));
var tickets = env.LINEAR_API_KEY ? await signedTickets(since, env.LINEAR_API_KEY, config).then((found) => ticketStats(found, config.tickets.dictatesTests)).catch((error) => ({ error: failure(error) })) : { error: "sem LINEAR_API_KEY" };
var { ready, working } = config.tickets;
var flow = ready === void 0 || working === void 0 || !env.LINEAR_API_KEY ? void 0 : await finishedTickets(since, env.LINEAR_API_KEY, config).then((found) => flowStats(found, ready, working)).catch((error) => ({ error: failure(error) }));
var repos = [];
for (const repo of config.repos) {
  try {
    const snapshot = await repoSnapshot(await cloned(repo), config);
    const prs = prStats(await mergedPrs(repo, since, tokenFor(repo, env)), classifier(config));
    repos.push({ repo, ...snapshot, prs });
  } catch (error) {
    repos.push({ repo, error: failure(error) });
  }
}
rmSync(work, { recursive: true, force: true });
var measure = { date, since, team, tickets, ...flow === void 0 ? {} : { flow }, repos };
var earlier = readdirSync(out).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name) && name < `${date}.json`).sort().at(-1);
var before = earlier ? JSON.parse(readFileSync2(join2(out, earlier), "utf8")) : void 0;
writeFileSync(join2(out, `${date}.json`), `${JSON.stringify(measure, null, 2)}
`);
writeFileSync(join2(out, "README.md"), renderReport(measure, before));
console.log(renderReport(measure, before));
if (repos.every((repo) => repo.error !== void 0)) process.exitCode = 1;
