// Gerado por esbuild.mjs a partir de src/. Não edite à mão.

// src/limits/main.ts
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// src/comando.ts
var escaparDado = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

// src/limits/rules.ts
var CONFIG_PATH = ".github/limits.json";
var MEASURES = ["maxBytes", "maxLines"];
var isMeasure = (key) => MEASURES.includes(key);
var parseCaps = (raw) => {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return `${CONFIG_PATH} n\xE3o \xE9 JSON`;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return `${CONFIG_PATH} deve ser um objeto de caminhos`;
  for (const [path, caps2] of Object.entries(value)) {
    if (typeof caps2 !== "object" || caps2 === null || Array.isArray(caps2)) return `${path}: os tetos devem ser um objeto`;
    for (const [key, cap] of Object.entries(caps2)) {
      if (!isMeasure(key)) return `${path}: medida desconhecida \xAB${key}\xBB; use ${MEASURES.join(" ou ")}`;
      if (!Number.isInteger(cap) || cap <= 0) return `${path}: ${key} deve ser um inteiro positivo`;
    }
  }
  return value;
};
var sizeOf = (contents) => ({
  maxBytes: contents.reduce((sum, text) => sum + Buffer.byteLength(text), 0),
  maxLines: contents.reduce((sum, text) => sum + text.split("\n").filter((line) => line.trim() !== "").length, 0)
});
var judge = (caps2, sizes2, base2) => {
  const findings2 = [];
  for (const [path, measures] of Object.entries(caps2)) {
    const size = sizes2.get(path);
    for (const measure of MEASURES) {
      const cap = measures[measure];
      if (cap !== void 0 && size !== void 0 && size[measure] > cap) findings2.push({ kind: "over", path, measure, size: size[measure], cap });
    }
  }
  for (const [path, measures] of Object.entries(base2 ?? {})) {
    for (const measure of MEASURES) {
      const from = measures[measure];
      if (from === void 0) continue;
      const to = caps2[path]?.[measure];
      if (to === void 0) findings2.push({ kind: "removed", path, measure, from });
      else if (to > from) findings2.push({ kind: "raised", path, measure, from, to });
    }
  }
  return findings2;
};
var UNIT = { maxBytes: "bytes", maxLines: "linhas" };
var message = (f) => {
  switch (f.kind) {
    case "over":
      return `${f.path}: ${f.size} ${UNIT[f.measure]}, acima do teto de ${f.cap}. Tire algo antes de acrescentar.`;
    case "raised":
      return `${f.path}: o teto de ${UNIT[f.measure]} subiu de ${f.from} para ${f.to}. Teto s\xF3 desce.`;
    case "removed":
      return `${f.path}: o teto de ${UNIT[f.measure]} (${f.from}) foi apagado. Teto s\xF3 desce.`;
  }
};

// src/limits/main.ts
var env = process.env;
var base = env.BASE_SHA ?? "";
var fail = (text) => {
  console.log(`::error title=Tetos::${escaparDado(text)}`);
  process.exit(1);
};
var git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
var filesIn = (path) => statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => filesIn(join(path, name))) : [path];
var read = (raw) => {
  const caps2 = parseCaps(raw);
  return typeof caps2 === "string" ? fail(caps2) : caps2;
};
if (!existsSync(CONFIG_PATH)) fail(`falta ${CONFIG_PATH}`);
var caps = read(readFileSync(CONFIG_PATH, "utf8"));
var sizes = /* @__PURE__ */ new Map();
for (const path of Object.keys(caps)) {
  if (existsSync(path)) sizes.set(path, sizeOf(filesIn(path).map((file) => readFileSync(file, "utf8"))));
}
var baseCaps;
if (base !== "" && !/^0+$/.test(base)) {
  try {
    git(["cat-file", "-e", `${base}^{commit}`]);
  } catch {
    fail(`o commit da base ${base} n\xE3o est\xE1 no checkout`);
  }
  try {
    baseCaps = read(git(["show", `${base}:${CONFIG_PATH}`]));
  } catch {
    baseCaps = void 0;
  }
}
var findings = judge(caps, sizes, baseCaps);
for (const f of findings) console.log(`::error title=Tetos::${escaparDado(message(f))}`);
var rows = Object.entries(caps).flatMap(
  ([path, measures]) => Object.entries(measures).map(([measure, cap]) => `| ${path} | ${sizes.get(path)?.[measure] ?? "n\xE3o existe"} | ${cap} |`)
);
var summary = `## Tetos

| Caminho | Tamanho | Teto |
|---|---|---|
${rows.join("\n")}

${findings.length ? findings.map((f) => `- ${message(f)}`).join("\n") : "Tudo dentro dos tetos."}
`;
console.log(summary);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
process.exitCode = findings.length ? 1 : 0;
