# ci

Portão de PR, CI e checagens de segurança, de identificadores em inglês e de comentários, reutilizáveis para os projetos do Nadai.

O portão roda nas máquinas do GitHub, responde em segundos e escreve o motivo **no próprio PR**: o número, o limite e o que fazer. Ele também grava o commit status `portao` no head do PR, que é o contexto que um ruleset pode exigir.

## Adotar num repo

1. **Settings → Actions → General:** permitir actions e workflows reutilizáveis de outros repositórios ("Allow all actions and reusable workflows", ou incluir `eunadai/ci` na lista).
2. **Criar `.github/workflows/portao.yml`:**

   ```yaml
   name: Portão
   on:
     # pull_request_target roda o caller como ele está na base: um PR não muda o caller do próprio run.
     pull_request_target:
       branches: [main]
       types: [opened, synchronize, reopened, edited, labeled, unlabeled, ready_for_review]
     workflow_dispatch:
       inputs:
         pr: { description: Número do PR, type: number, required: true }
         sha: { description: SHA do head do PR, type: string, required: false }
   concurrency:
     # Um grupo por PR. O disparo manual e o `edited` sem troca de base (que o portão pula) ficam num
     # grupo só deles: nunca cancelam um run de verdade, nem são cancelados.
     group: portao-${{ (github.event.action == 'edited' && !github.event.changes.base) && github.run_id || github.event.pull_request.number || github.run_id }}
     cancel-in-progress: true
   permissions:
     contents: read
   jobs:
     portao:
       permissions:
         contents: read
         pull-requests: write
         issues: write
         statuses: write
       uses: eunadai/ci/.github/workflows/portao.yml@v1
       with:
         pr: ${{ format('{0}', inputs.pr) }}
         sha: ${{ inputs.sha }}
   ```

   O `pull_request_target` é seguro aqui porque o portão não baixa nem roda nada do PR: ele só lê o PR pela API. Ele não serve para o `seguranca.yml`, que roda as ferramentas no código do PR. O `edited` faz o portão rodar de novo quando o PR muda de base, e só nesse caso. Um caller antigo, com `pull_request`, continua funcionando.

   Depois, criar o `.github/portao.json` com as regras que fazem sentido para o repo (veja abaixo).
3. **Criar a label de aprovação**, se o repo usar a regra de tamanho: `gh label create aprovado-nadai`.

Se o repo exige checks por ruleset, exija o contexto **`portao`** (o commit status), não o check do job (`portao / portao`).

### Status que só o portão grava (opcional, GitHub App)

Sem isto, qualquer workflow com `statuses: write` consegue gravar um status `portao`, inclusive um workflow novo adicionado no próprio PR. Com um GitHub App do portão, o ruleset passa a exigir o `portao` **vindo do App**. A chave do App fica num environment que só o branch padrão alcança: um workflow do PR roda em outra ref, não lê a chave, e um status que ele grave não libera o merge.

1. Criar um GitHub App na sua conta com uma permissão só, **Commit statuses: Read and write**, sem webhook, e instalar no repo. Anotar o *Client ID* e gerar uma chave privada.
2. No repo, criar o environment `portao` com **Deployment branches and tags → Selected branches: `main`**, e guardar a chave nele como o secret `PORTAO_APP_KEY`.
3. No caller acima, passar o App e o environment:

   ```yaml
       uses: eunadai/ci/.github/workflows/portao.yml@v1
       with:
         pr: ${{ format('{0}', inputs.pr) }}
         sha: ${{ inputs.sha }}
         ambiente: portao
         app-client-id: <Client ID do App>
       secrets:
         PORTAO_APP_KEY: ${{ secrets.PORTAO_APP_KEY }}
   ```

4. No ruleset, na checagem `portao`, trocar a origem de "any source" para o App.

Um disparo manual precisa rodar no branch padrão, onde o environment deixa: `gh workflow run portao.yml --ref main -f pr=<n> -f sha=<head do PR>`. O `sha` garante que um disparo para um head que já mudou nunca aprova o head novo. Com o App, o disparo roda no branch base do PR e o `sha` é obrigatório na prática: um disparo em outro branch, ou sem `sha` fora do branch do PR, reprova sem tocar no PR (nem comentário, nem status); por isso, com o App, um PR cuja base não é o branch padrão não pode ser disparado (a chave só chega ao branch padrão, e o run tem de estar na base do PR). Se o caller pede o App e o token não sai (chave errada, App fora do repo), o portão reprova dizendo o que conferir.

## Regras (`.github/portao.json`)

Nenhuma regra fica ligada sem config. O arquivo é lido do **branch base** do PR. Por isso, mudar o config num PR só vale depois do merge, e o PR não consegue afrouxar o próprio portão. Um PR que mexe no `portao.json`, no `identifiers.json`, no `comments.json` ou em qualquer arquivo de `.github/workflows/` recebe um aviso de "olho humano" no comentário: qualquer workflow pode gravar o status `portao`. Para que só o portão consiga, veja "Status que só o portão grava".

| Campo | O que faz |
|---|---|
| `tamanho.limite` | Máximo de linhas de lógica por PR. Por padrão, soma adições e remoções (veja `tamanho.contar`). |
| `tamanho.contar` | O que soma no limite: `"adicionadas-e-removidas"` (padrão, quando o campo não vem) ou `"adicionadas"`, em que só as linhas adicionadas contam e um PR que só apaga código passa. O comentário de reprovação e o summary dizem qual contagem valeu. |
| `tamanho.ignorar` | Globs que não contam, somados ao padrão: docs, markdown, testes, gerados, lockfiles, JSON de dados e binários. `package.json` e `tsconfig*.json` sempre contam. |
| `tamanho.labelAprovado` | A label que libera o limite (padrão `aprovado-nadai`). Ela só vale se quem a aplicou foi o dono do repo. |
| `tamanho.aprovadores` | Lista (não vazia) de logins do GitHub cuja label libera o limite. Sem o campo, só vale a label aplicada pelo dono do repo. Em repo de organização o dono é a org, que nunca aplica uma label: liste ali as pessoas. Os logins comparam sem diferenciar maiúsculas. Uma lista vazia é config inválida, nunca «qualquer um». |
| `soDocs` | Globs de documentação: um PR que só mexe nesses arquivos passa. |
| `isento` | `{ headRef, autor }`: o PR com essa branch **e** esse autor passa (ex.: «Versão nova» do changesets). |

Exemplo:

```json
{
  "tamanho": { "limite": 400, "ignorar": ["prototipo/**"], "labelAprovado": "aprovado-nadai", "aprovadores": ["fulana", "beltrano"] },
  "soDocs": ["docs/**", "**/*.md"],
  "isento": { "headRef": "changeset-release/main", "autor": "github-actions[bot]" }
}
```

## CI Node (`ci-node.yml`)

Roda o CI de um repo Node **num job só**: uma vaga na fila e uma instalação por run. Depois disso, cada script do `package.json` roda como um passo próprio. Um script que não existe é pulado com aviso no summary.

```yaml
jobs:
  ci:
    uses: eunadai/ci/.github/workflows/ci-node.yml@v1
    with:
      runner: '["ubuntu-latest"]'
      scripts: '["typecheck","lint","test"]'
      env: '{"CI":"true"}'
```

Sem `runner`, o job roda em `["self-hosted","macOS"]` (o padrão do input). Em repo público, passe `runner` com uma máquina do GitHub: o padrão `self-hosted` rodaria código de PR de fork na máquina do runner.

Só `typecheck`, `lint` e `test` viram passo, nessa ordem. Outro nome em `scripts` gera um aviso e não roda: use um job próprio.

### Entradas opcionais

Todas vêm desligadas. Sem elas, o job roda os mesmos passos de antes.

```yaml
jobs:
  ci:
    permissions:
      contents: read
      statuses: write # só para status-context
    uses: eunadai/ci/.github/workflows/ci-node.yml@v1
    with:
      runner: '["ubuntu-latest"]'
      fetch-depth: 0
      npm-cache: true
      skip-docs: '["^docs/", "\\.md$"]'
      pr-scripts: '["check:changeset"]'
      status-context: checks
```

- **`fetch-depth`** (padrão `1`): a profundidade do checkout.
- **`skip-docs`** (padrão `[]`): regex de caminhos. Num `pull_request`, se todo arquivo do PR bate com alguma, o job pula a instalação e os scripts, passa e diz isso no summary. A comparação é com a base do PR (`git diff --no-renames base...head`), então um arquivo movido de `src/` para `docs/` não conta como documentação. Pede `fetch-depth: 0`; com outro valor, o job falha e diz por quê.
- **`npm-cache`** (padrão `false`): guarda o `~/.npm` (nunca o `node_modules`), com a chave `<os>-npm-<hash do node-version-file>-<hash dos package-lock.json>` e volta ao último cache do mesmo sistema e Node quando o lockfile muda.
- **`pr-scripts`** (padrão `[]`): scripts do `package.json` que rodam só em `pull_request`, depois do `npm ci` e antes do `typecheck`, na ordem da lista. Eles recebem `BASE_SHA`, `HEAD_SHA`, `HEAD_REF`, `HEAD_REPO`, `BASE_REF` e `REPOSITORY`. O primeiro que falha para o job. Um nome que não existe no `package.json` também falha, ao contrário dos scripts de `scripts`: uma checagem de PR não pode sumir em silêncio.
- **`status-context`** (padrão vazio): o nome de um commit status com o resultado do job, `success` ou `failure`, com o link do run. Num `pull_request`, ele vai no head do PR; nos outros eventos, no `GITHUB_SHA`. O chamador dá `statuses: write`. Num PR de fork ou do Dependabot, o token é só leitura e o status não sai.

Para um ruleset, exija o commit status de `status-context`, e não o check do job (`<job chamador> / checks`), como no `portao`. O check do job não chega a um PR cujo CI roda por `workflow_dispatch`, e o commit status chega. Não chame o job chamador pelo mesmo nome do status, para os dois não se confundirem na lista de checks.

## CI Python (`ci-python.yml`)

Roda o CI de um repo Python **num job só**: uma instalação por run, e depois cada comando como um grupo próprio. A instalação segue o que o repo tem: `uv.lock` → `uv sync --frozen`; senão `pyproject.toml` → `pip install -e .` (com o extra `dev`, se o projeto declarar um); senão `requirements.txt` → `pip install -r`. O Python vem do `.python-version` do repo, ou do input `python-version` (padrão `3.12`).

```yaml
jobs:
  ci:
    uses: eunadai/ci/.github/workflows/ci-python.yml@v1
    with:
      comandos: '["python -B -m unittest discover -s tests -t .", "python -m meu_pacote verify"]'
      env: '{"CI":"true"}'
```

Todos os comandos rodam, mesmo depois de um falhar, para que um run mostre todos os vermelhos; o job falha se algum falhou, e o resumo diz qual. Sem `comandos`, roda `python -m pytest`. O padrão do `runner` já é uma máquina do GitHub (`["ubuntu-latest"]`). Num repo com Git LFS, passe `lfs: true`: os arquivos vêm junto e ficam no cache do Actions entre os runs, e só o que mudou é baixado de novo.

## Suíte agendada só quando há mudança (`changes-since-green.yml` e `failure-issue.yml`)

Para uma suíte lenta (um e2e completo) que roda agendada, e não a cada PR. `changes-since-green.yml` acha o último run verde do próprio workflow na branch padrão e diz se algo mudou desde aquele commit: mudança só em `docs/` ou em `*.md` não conta (input `ignore`, uma lista JSON de regex). Sem run verde anterior, roda. No disparo manual, roda sempre. `failure-issue.yml` abre uma issue quando o run falha, com o link do run e os commits que entraram desde o último verde; se a issue já está aberta, comenta nela; quando volta a passar, fecha.

```yaml
name: e2e agendado
on:
  schedule:
    - cron: '0 6 * * 1,3,5' # segunda, quarta e sexta, 3h em Brasília
  workflow_dispatch:
permissions:
  contents: read
jobs:
  changes:
    permissions:
      contents: read
      actions: read
    uses: eunadai/ci/.github/workflows/changes-since-green.yml@v1
  e2e:
    needs: changes
    if: needs.changes.outputs.changed == 'true'
    runs-on: ubuntu-latest
    steps:
      - run: echo "a suíte do projeto"
  notice:
    needs: [changes, e2e]
    if: always()
    permissions:
      contents: read
      issues: write
    uses: eunadai/ci/.github/workflows/failure-issue.yml@v1
    with:
      result: ${{ needs.e2e.result }}
      base: ${{ needs.changes.outputs.base }}
```

Um run pulado por falta de mudança termina verde, e um run que falhou continua rodando nos dias seguintes até passar, comentando na mesma issue.

## Medida semanal (`launchd/`)

Toda sexta às 06:00, o mini mede o que o fluxo dos agentes produz e grava no ramo `measures`: um `AAAA-MM-DD.json` por semana e um `README.md` com a mudança desde a semana anterior. Roda no mini, e não no Actions, para ler os repositórios com o login do `gh` de lá, sem guardar token em segredo de CI. Os repositórios e os padrões ficam em [`measure.json`](measure.json).

- **O que os agentes recebem:** o tamanho das regras, dos `AGENTS.md`, das skills e do workflow dos grupos, e quantos remendos datados há neles.
- **Tickets assinados:** quantos ganharam `ok-eng` na semana, a mediana de palavras e quantos ditam testes em vez de dizer o resultado. Só mede se houver uma API key do Linear em `~/.measure/linear-key`.
- **Repositórios:** teste por lógica, maior arquivo de teste, tamanho das instruções e, dos PRs mergeados na semana, o tempo do aberto ao merge, quantos foram refeitos depois de abertos e quantos têm mais que o dobro de teste que de lógica.

Um item que falha vira uma linha «não deu para medir» e o resto segue. O script atualiza o próprio clone em `~/.measure/ci` a partir do `main` antes de medir. Instalar no mini:

```sh
git clone https://github.com/eunadai/ci.git ~/.measure/ci
cp ~/.measure/ci/launchd/ai.nadai.measure-weekly.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ai.nadai.measure-weekly.plist
```

O log fica em `~/Library/Logs/measure-weekly.log`. Para rodar agora: `launchctl kickstart gui/$(id -u)/ai.nadai.measure-weekly`.

## Segurança (`seguranca.yml`)

Roda três ferramentas de código aberto nas máquinas do GitHub (`ubuntu-latest`), sem code scanning:

- **OSV-Scanner:** dependências com vulnerabilidade conhecida, pelos lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `poetry.lock`, `uv.lock`, `Pipfile.lock`, `requirements*.txt`);
- **Semgrep CE:** padrões inseguros no código, com as regras do registry (padrão `p/default`), baixadas a cada run;
- **gitleaks:** segredos nos commits do PR, com `--redact` (o valor de um segredo nunca aparece).

Num PR, só conta o que o diff introduziu: o que já existia na base não aparece. O resultado vai para o summary do run, para anotações nos arquivos e para o commit status **`seguranca`** no head do PR. Por padrão, **só avisa**: o status fica `success` com "N achados novos (só aviso)". Com `bloquear: true`, um achado novo (ou uma ferramenta que não rodou) dá `failure` e um comentário fixo no PR dizendo o quê.

**Num PR em rascunho, o Semgrep não roda** (é a etapa mais cara); o OSV e o gitleaks rodam sempre. Quando o PR sai do rascunho (`ready_for_review`), o run completo acontece.

Criar `.github/workflows/seguranca.yml` no projeto:

```yaml
name: Segurança
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  # Opcional: varredura completa semanal e manual (só summary e anotações, sem status).
  schedule:
    - cron: '0 9 * * 1'
  workflow_dispatch:
concurrency:
  group: seguranca-${{ github.ref }}
  cancel-in-progress: true
permissions:
  contents: read
jobs:
  seguranca:
    permissions:
      contents: read
      statuses: write
      # pull-requests: write   # só com bloquear: true, para o comentário
    uses: eunadai/ci/.github/workflows/seguranca.yml@v1
    # with:
    #   bloquear: true
    #   ferramentas: '["semgrep","gitleaks"]'
```

Para exigir a segurança num ruleset, use `bloquear: true` e exija o contexto **`seguranca`** (o commit status).

| Input | Padrão | O que faz |
|---|---|---|
| `ferramentas` | `'["osv","semgrep","gitleaks"]'` | Quais rodar. Um projeto sem lockfile pode tirar o `osv`. |
| `bloquear` | `false` | `false`: os achados só avisam. `true`: achado novo reprova (status `failure`, comentário e código de saída diferente de zero). |
| `escopo` | `''` | `''` decide pelo evento: `diff` num `pull_request`, `completo` nos outros (`schedule`, `workflow_dispatch`, `push`). `diff` ou `completo` força. |
| `semgrep-config` | `p/default` | Os rulesets do Semgrep (registry ou caminho no repo, ex. `.semgrep/`), separados por espaço. Num PR, um caminho do repo vale como está na base. |
| `ci-ref` | `v1` | A ref deste repo de onde vem o `dist/seguranca.mjs`. |
| `timeout` | `10` | Minutos do job. |

### Falsos positivos

Cada ferramenta usa o próprio mecanismo, no repo do projeto. Num PR, esses arquivos valem **a partir do branch base**: um PR não consegue silenciar os próprios achados, e um PR que mexe neles, ou em qualquer workflow, recebe um aviso de "olho humano" no summary.

| Ferramenta | Como suprimir |
|---|---|
| OSV-Scanner | `osv-scanner.toml` na raiz: `[[IgnoredVulns]]` com `id`, `reason` e `ignoreUntil` (ponha sempre uma data de validade). |
| Semgrep | `// nosemgrep: <regra>` na linha, ou `.semgrepignore` para caminhos (fixtures, gerados). |
| gitleaks | `.gitleaksignore` com o fingerprint do achado (está no summary), ou `gitleaks:allow` na linha; regras próprias em `.gitleaks.toml`. |

Os comentários na linha (`nosemgrep`, `gitleaks:allow`) fazem parte do diff e ficam à vista na revisão.

O caller é a exceção: ele roda a partir do PR, então com `bloquear: true` um PR que edita o workflow caller desliga o check nesse PR. Por isso qualquer mudança em workflow recebe o aviso.

### Custo em minutos

Um job em `ubuntu-latest`, fora da fila do runner self-hosted. Estimativa por run de PR num repo pequeno a médio: **~1,5–3,5 min** (cobrado como 2–4 min, porque o GitHub arredonda por job), quase todo no Semgrep. Em repo público é grátis; em repo privado sai da cota do plano (2000 min/mês no Free). Para gastar menos: o `concurrency` com `cancel-in-progress` do exemplo, o Semgrep fora dos rascunhos, e tirar do `ferramentas` o que não se aplica.

As versões das ferramentas são fixas no `seguranca.yml` (os binários conferidos por SHA-256) e sobem por PR aqui.

## Identificadores em inglês (`identifiers.yml`)

Confere que o código novo dá nomes em inglês: componentes, variáveis, funções, tipos, arquivos, pastas, rotas, chaves de i18n, design tokens e eventos. Num PR, cada identificador que o diff **adiciona** é quebrado em palavras (camelCase, PascalCase, snake_case, kebab-case, dot.case), e uma palavra que o cspell não conhece em inglês mas conhece em pt-BR vira achado. A comparação ignora acento: `cartao` e `cartão` contam igual.

O que nunca entra:

- **comentários e strings com espaço** (texto, mensagem de log): o idioma deles é regra de cada projeto. Uma string sem espaço (chave, rota, nome de evento) é conferida;
- **arquivos de i18n, docs, markdown, lockfiles, gerados** (`locales/`, `i18n/`, `*.po`, `dist/`, `*.lock` e afins);
- **código legado**: um identificador que já existe na base, num arquivo que o check confere (código ou nome de arquivo; docs, markdown, i18n, os globs de `ignore` e arquivos de dados — `*.xml`, `*.db` e `assets/db/` — não valem), não conta, então chamar `calcularTotal()` de uma linha nova não é achado, mas criar `calcularFrete()` é. A busca na base nem lê esses arquivos, então um texto grande ali (uma Bíblia em XML) não deixa o check lento;
- **palavra que o cspell não conhece em nenhum dos dois** (sigla, jargão, nome de marca): ela não é tratada como português.

Termos do domínio sem tradução já passam: `cpf`, `cnpj`, `cep`, `pix`, `boleto`, `nfe`, `nfse`. O resultado vai para o summary, para anotações nas linhas e para o commit status **`identifiers`** no head do PR. Por padrão, **só avisa**; com `block: true`, um identificador novo em português dá `failure`.

Criar `.github/workflows/identifiers.yml` no projeto:

```yaml
name: Identificadores
on:
  pull_request:
    types: [opened, synchronize, reopened]
concurrency:
  group: identifiers-${{ github.ref }}
  cancel-in-progress: true
permissions:
  contents: read
jobs:
  identifiers:
    permissions:
      contents: read
      statuses: write
    uses: eunadai/ci/.github/workflows/identifiers.yml@v1
    # with:
    #   block: true
```

Comece só avisando. Quando a lista de palavras do projeto estabilizar, ligue `block: true` e exija o contexto **`identifiers`** num ruleset. Para pegar o achado antes do push, veja [Checks locais](#checks-locais-antes-do-push-local-checks).

| Input | Padrão | O que faz |
|---|---|---|
| `block` | `false` | `false`: os achados só avisam. `true`: identificador novo em português (ou o check que não rodou) reprova. |
| `ci-ref` | `v1` | A ref deste repo de onde vêm o `dist/identifiers.mjs` e o cspell. |
| `timeout` | `5` | Minutos do job. |

### Palavras e caminhos do projeto (`.github/identifiers.json`)

Opcional, e lido do **branch base** do PR: um PR não consegue liberar as próprias palavras. Uma palavra nova do domínio entra por um PR antes (ou no mesmo PR, só avisando). O próprio arquivo nunca é conferido, então o PR que só adiciona palavras a ele passa; o portão marca esse PR para olho humano.

```json
{
  "words": ["frete", "lojista"],
  "ignore": ["legacy/**", "supabase/migrations/**"]
}
```

| Campo | O que faz |
|---|---|
| `words` | Palavras que passam, além dos termos do domínio acima (sem diferença de caixa ou acento). |
| `ignore` | Globs que não são conferidos, somados ao padrão. Também ficam fora da busca de legado na base. Um glob que nunca casa com um caminho (absoluto, com pasta vazia como em `lib/`, com `.` ou `..`) dá um aviso, sem mudar o resultado. |

O cspell (10.4.0) e o dicionário pt-BR são fixos pelo `dist/identifiers/package-lock.json`, com hash de integridade, e sobem por PR aqui. Um run de PR leva poucos segundos depois da instalação.

## Comentários (`comments.yml`)

Confere as duas partes mecânicas da regra de [`docs/convencoes/comentarios.md`](docs/convencoes/comentarios.md) nos comentários que um PR **adiciona ou muda**, em JS, TS e Python (`.ts .tsx .mts .cts .js .jsx .mjs .cjs .py .pyi`). Um comentário conta quando uma das linhas dele é uma linha adicionada do diff (do merge base ao head); comentário velho que ninguém tocou nunca reprova. Duas regras:

- **Bloco longo:** um bloco com mais de 3 linhas de texto. Bloco é uma sequência de comentários em linhas seguidas (várias linhas `//` ou `#` seguidas são um bloco). Num `/* */` ou `/** */`, a linha que só tem o delimitador (`/*`, `/**` ou `*/`) não conta, e toda linha com texto conta, inclusive `/** texto` e `texto */`: passam até 3 linhas de texto, em qualquer formato. Um comentário depois de código na mesma linha é um bloco sozinho. Se o PR muda uma linha de um bloco, o bloco inteiro é julgado.
- **História:** numa linha de comentário adicionada, um ticket (só com `ticketPrefixes` no config: `PES-123`), um PR (`PR #12`, `PR 12`, `PR 1c`, `pull request 7`, `(#123)`, `#45`), um commit (7 a 40 caracteres hex minúsculos, com letra e número), uma data (`2026-12-10`, `10/12/2026`, `em 10/12`, `3 de dezembro de 2026`, `December 3, 2026`) ou um nome de agente (`Claude`, `Codex`, `ChatGPT`, `Copilot`, `OpenBot`). Cada achado diz o arquivo, a linha, a regra e o trecho.

Os comentários vêm de um parser de verdade, não de regex: o Babel (`@babel/parser`, empacotado no `dist/`) para JS e TS, e o `tokenize` do próprio Python (`python3`, que já vem no `ubuntu-latest`) para Python. Um `//` dentro de string, regex ou template, um `#` dentro de string e as docstrings nunca contam como comentário.

O que nunca é julgado:

- **diretivas de ferramenta e comentários mágicos:** `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `@ts-check`, `eslint-disable*`, `eslint-enable`, `/* eslint … */`, `/* global … */`, `prettier-ignore`, `istanbul`/`v8`/`c8 ignore`, `biome-ignore`, `///` com `<reference`, `#__PURE__`, `@jsx…`, `webpack…:`, `sourceMappingURL`, `@vitest-environment`, `@jest-environment`, `@refresh`, `@flow`, `@format`; em Python, o shebang, a linha de encoding, `# type:`, `# noqa`, `# pragma:`, `# fmt: off/on/skip`, `# isort:`, `# pylint:`, `# mypy:`, `# pyright:`, `# ruff:`. Uma diretiva não conta como linha do bloco;
- **cabeçalhos de licença** (`@license`, `@preserve`, `/*!` e o bloco antes do código com copyright ou licença) e **arquivos gerados** (`@generated` nas 10 primeiras linhas);
- **o JSDoc que tipa um arquivo `.js`** (`@type {…}`, `@param {…}`, `@returns {…}`, `@typedef {…}` e afins): o `checkJs` lê como código;
- **os caminhos padrão:** os mesmos do `identifiers` (docs, markdown, lockfiles, `dist/`, gerados, i18n e afins), mais `**/migrations/**`, `**/__snapshots__/**`, `*.snap`, `*.d.ts`, `vendor/` e `node_modules/`.

Não há marcador para pular um comentário na linha. Um arquivo que o parser não consegue ler vira aviso, sem mudar o veredito.

**O limite:** o check não julga se o comentário explica um porquê ou repete o código, nem acha nome de pessoa. Isso continua com a revisão.

O resultado vai para o summary, para anotações nas linhas e para o commit status **`comments`** no head do PR. Ao contrário do `identifiers`, ele **bloqueia por padrão**: um achado, ou o check que não rodou (config inválido, `python3` ausente), dá `failure`. Com `block: false`, só avisa.

Criar `.github/workflows/comments.yml` no projeto:

```yaml
name: Comentários
on:
  pull_request:
    types: [opened, synchronize, reopened]
concurrency:
  group: comments-${{ github.ref }}
  cancel-in-progress: true
permissions:
  contents: read
jobs:
  comments:
    permissions:
      contents: read
      statuses: write
    uses: eunadai/ci/.github/workflows/comments.yml@v1
    # with:
    #   block: false
```

Para exigir num ruleset, exija o contexto **`comments`** (o commit status).

| Input | Padrão | O que faz |
|---|---|---|
| `block` | `true` | `true`: um achado (ou o check que não rodou) reprova. `false`: os achados só avisam. |
| `ci-ref` | `v1` | A ref deste repo de onde vem o `dist/comments.mjs`. |
| `timeout` | `5` | Minutos do job. |

### Tickets e caminhos do projeto (`.github/comments.json`)

Opcional, e lido do **branch base** do PR: um PR não consegue se liberar. O portão marca para olho humano o PR que mexe nele.

```json
{
  "ticketPrefixes": ["PES"],
  "ignore": ["legacy/**"]
}
```

| Campo | O que faz |
|---|---|
| `ticketPrefixes` | Os prefixos da regra de ticket (letras e números, com maiúsculas e minúsculas como no ticket): `PES` acha `PES-123`, nunca `pes-123`. Sem o campo, não há regra de ticket: um `[A-Z]+-\d+` genérico pegaria `UTF-8`, `SHA-256` e `ISO-8601`. |
| `ignore` | Globs que não são conferidos, somados ao padrão. |

Para pegar o achado antes do push, veja [Checks locais](#checks-locais-antes-do-push-local-checks).

## Tetos de tamanho (`limits.yml`)

Cada caminho ganha um teto em bytes ou em linhas não vazias, somadas por pasta. O check reprova o PR que passa de um teto, e também o que sobe ou apaga um teto que já estava na base: teto só desce. Um caminho que ainda não existe passa.

`.github/limits.json`, lido do head e comparado com o da base:

```json
{
  "WORKFLOW.md": { "maxBytes": 8192 },
  "src": { "maxLines": 800 }
}
```

O caller:

```yaml
name: Tetos
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  limits:
    uses: eunadai/ci/.github/workflows/limits.yml@v1
```

## Checks locais, antes do push (`local-checks`)

O `identifiers`, o `comments` e a contagem do portão também rodam no clone, sem token do GitHub e sem rede. O `local-checks` compara a branch com a base do mesmo jeito que as Actions comparam o PR: do merge base ao head, com o `.github/identifiers.json`, o `.github/comments.json` e o `.github/portao.json` lidos da base. Ele imprime o mesmo summary que a Action escreveria e sai com `1` quando um check reprova. Assim o erro aparece antes do push, e não depois de mais uma volta de CI.

Ligar num repo, no `package.json` (npm ou pnpm):

```json
{
  "devDependencies": {
    "ci": "github:eunadai/ci#v1"
  },
  "scripts": {
    "prepare": "command -v local-checks >/dev/null && local-checks install || true"
  }
}
```

É só isso: nenhum script nem hook versionado no repo. Num clone de desenvolvimento, o `prepare` roda a cada install e faz duas coisas:

- **instala o cspell** e o dicionário pt-BR, pelo mesmo `dist/identifiers/package-lock.json` que a Action usa. Só esse passo precisa de rede: sem rede, ele só avisa, e o check roda depois de um `local-checks setup` que dê certo;
- **liga o pre-push** na pasta de hooks do git (`.git/hooks/pre-push`, a mesma para todos os worktrees do clone). O hook só chama o `local-checks pre-push`, então uma correção do check chega pelo pacote, e o próximo install reescreve o hook. Se o clone já tem um `pre-push` de outra ferramenta, ele fica como está: o install avisa e diz a linha para chamar de lá (`node_modules/.bin/local-checks pre-push "$@"`).

**Clone com `core.hooksPath` definido** (por exemplo `.githooks`, da receita antiga): o install não muda essa config e, por isso, não liga o hook, só avisa. Para ligar, tire a config em cada clone e o hook antigo do repo, e rode o install de novo:

```sh
git config --unset core.hooksPath
git rm .githooks/pre-push   # o hook versionado da receita antiga, num PR do repo
npm install                 # ou pnpm install: o install liga o pre-push em .git/hooks
```

O install nunca quebra: ele sai com `0` e não faz nada no CI (`CI` definido), fora da raiz de um work tree git (um `git archive`, um pacote dentro de `node_modules`) e numa pasta que o repo exclui (abaixo). Sem as devDependencies (`npm ci --omit=dev`, `pnpm install --prod`, `NODE_ENV=production`), o bin não existe: o `command -v` pula a chamada, em vez de o script sair com 127 e derrubar o install.

O pre-push lê as refs que o git manda e confere **cada branch enviada**, pelo commit enviado e não pelo `HEAD` do checkout: `git push`, `git push origin HEAD:refs/heads/x`, um sha direto e outra branch dão o mesmo resultado que a Action daria no PR. A remoção de branch e as tags passam direto. Um checkout sem o bin (um worktree sem install), um worktree com um bin de antes da v1.11 (que não conhece o `pre-push`; o hook é um só para todos os worktrees do clone) e um clone sem o cspell passam com aviso: no bin antigo, o aviso diz para rodar o install. Só esse erro libera o push; qualquer outra falha do bin continua barrando. O push é barrado quando um check reprova:

- **o portão:** a contagem passa do limite. Num PR com a label `aprovado-nadai`, que daqui não dá para ver, envie com `LOCAL_CHECKS_SKIP_SIZE=1 git push`: só a contagem é pulada, o identifiers continua;
- **o identifiers:** um identificador novo em português, quando o repo usa `block: true` no caller e diz o mesmo aqui (`"block": true`, abaixo). Sem isso, ele só avisa, como a Action;
- **o comments:** um achado nos comentários, só quando o repo ligou o check aqui (`"comments": true`, abaixo). Sem a chave, o pre-push não roda o comments e fica como antes.

`git push --no-verify` pula o hook inteiro.

O que é do repo fica na chave `localChecks` do `package.json`, opcional:

```json
{
  "localChecks": {
    "block": true,
    "comments": true,
    "skipInstallIn": ["~/.canvas", "$CANVAS_ORIGEM", "$CANVAS_FERRAMENTA"]
  }
}
```

| Campo | O que faz |
|---|---|
| `block` | O identifiers reprova num achado, no pre-push e no `local-checks` sem `--block`. Use quando o caller do repo tem `block: true`. |
| `comments` | O pre-push roda o comments, e um achado barra o push, como o `block: true` padrão do caller. No `local-checks` sem check, o comments reprova só com a chave; sem ela, só avisa. |
| `skipInstallIn` | Pastas onde o install não faz nada, como a instalação que uma ferramenta faz de si mesma. `~` é a home; `$NOME` é uma variável de ambiente, e a entrada é ignorada quando a variável não existe. Uma subpasta de uma delas também conta. |

Para rodar à mão ou no lint, um script como `"check:ci": "local-checks"` (`"lint": "eslint . && npm run check:ci"`).

```sh
local-checks                       # os três checks, contra origin/HEAD (ou origin/main)
local-checks identifiers --block   # só o identifiers, reprovando como o block: true do caller
local-checks comments              # só o comments, que assim reprova sempre, como o caller padrão
local-checks portao --base origin/develop
local-checks setup                 # instala o cspell (o install já faz isso)
local-checks --help
```

| Opção | Padrão | O que faz |
|---|---|---|
| `identifiers`, `portao`, `comments` | os três | Quais checks rodar. O `comments` pedido pelo nome reprova num achado. |
| `--base <ref>` | `origin/HEAD`, ou `origin/main` | A base do PR. |
| `--head <ref>` | `HEAD` | O que vai para o PR. |
| `--block` | desligado (ou `localChecks.block`) | O `identifiers` reprova num achado. Use se o caller do repo tem `block: true`. |

O que o local não vê, e por isso pode diferir da Action:

- **o que não foi commitado:** só conta o que está no `--head`, como no PR;
- **a base desatualizada:** sem rede, a base é o `origin/main` do último `git fetch`;
- **as labels e o autor do PR:** a label de aprovação nunca libera o limite, e o `isento` nunca vale. Quando o limite estoura, o comando lembra da label;
- **a versão:** o `package-lock.json` do repo fixa o commit da `v1` instalada. Quando a `v1` andar, `npm install -D github:eunadai/ci#v1` traz a nova.

Num clone deste repo, o mesmo comando roda sem instalar nada no projeto: `npm ci --prefix dist/identifiers` uma vez, e depois `node <clone>/dist/local-checks.mjs` na pasta do projeto. Para usar outro cspell, aponte `CSPELL_DIR` para a pasta dele.

## Clones locais em dia (`scripts/repo-sync.sh`)

Mantém os clones de uma máquina alinhados com o remoto, sem nunca mexer em trabalho em andamento. A cada execução, pergunta a cada remoto para onde apontam as refs (`git ls-remote`, sem baixar nada), faz `fetch --all --prune` só nos repos em que algo mudou e avança por fast-forward toda branch local que está **só atrás** do upstream. Rodando a cada 60 s, um merge chega à máquina em cerca de um minuto. A cada `REPO_SYNC_FULL_EVERY` segundos (padrão 600), uma passada completa busca todos de novo e tenta outra vez o que tinha sido pulado. Os repos rodam 8 de cada vez (`REPO_SYNC_JOBS`). O resto fica como está e vai para o log:

- branch com commits locais que o remoto não tem;
- branch aberta numa worktree ligada (como as de agentes), a não ser que a worktree só espelhe o remoto: a branch segue a branch remota de mesmo nome e nenhum arquivo versionado tem alteração não commitada;
- branch em checkout cujos arquivos não commitados seriam sobrescritos (o `merge --ff-only` para antes de tocar em qualquer coisa);
- repo com rebase, merge, cherry-pick ou bisect em andamento.

Nunca roda stash, reset, rebase ou force.

```sh
scripts/repo-sync.sh --dry-run      # mostra o que faria
scripts/repo-sync.sh                # roda uma vez
scripts/repo-sync.sh install 60     # macOS: agente do launchd a cada 60 s (o padrão)
scripts/repo-sync.sh uninstall
```

A lista de repos fica fora deste repo, em `~/.config/repo-sync/repos` (ou `REPO_SYNC_CONFIG`): um caminho ou glob por linha, `#` para comentário. Só contam raízes de clone (pasta com `.git`), então um glob como `~/code/*/*` pega clones novos sozinho. O log fica em `~/Library/Logs/repo-sync.log` no macOS (ou `REPO_SYNC_LOG`) e registra cada avanço e cada pulo ou falha uma vez, até mudar. Com `REPO_SYNC_NOTIFY=1` no `install`, cada pulo ou falha nova também vira notificação do macOS.

## Convenções de código

Valem para todo repositório em que o Nadai trabalha com agentes (Claude e Codex), use ele este CI ou não:

- [`docs/convencoes/testes.md`](docs/convencoes/testes.md): que testes entram, o estado com vários eventos num teste em tabela, e só o que o CI roda.
- [`docs/convencoes/comentarios.md`](docs/convencoes/comentarios.md): comentário só quando for mesmo necessário, em até 3 linhas, sem contar a história. O tamanho e a história são conferidos pelo [`comments.yml`](#comentários-commentsyml).

Elas chegam aos agentes pelas instruções globais do Nadai (`~/.claude/CLAUDE.md`, que o Codex lê como `~/.codex/AGENTS.md`). O `CLAUDE.md` de um repositório não copia o texto: só registra uma exceção daquele projeto, quando houver.

## Desenvolvimento

```sh
npm ci
npm test            # vitest + @effect/vitest
npm run typecheck
npm run build       # gera dist/portao.mjs, dist/seguranca.mjs, dist/identifiers.mjs, dist/comments.mjs e dist/local-checks.mjs (commitados)
```

O `dist/` é commitado, e o CI falha se ele estiver desatualizado em relação a `src/`.

### Lançar uma versão

Criar a tag no commit do `main` e enviar só ela:

```sh
git tag v1.x.y origin/main
git push origin v1.x.y
```

O `release.yml` faz o resto: confere que o commit está no `main`, roda o typecheck, os testes e o `check:dist`, cria a release com as notas geradas e move a `v1` para o mesmo commit. Se uma conferência falha, nada é criado nem movido: corrija, apague a tag (`git push origin :v1.x.y`) e envie de novo. A `v1` só anda se a tag nova for a maior da major, então um backport nunca a puxa para trás. Rodar de novo uma release que já existe não duplica nada.

O `GITHUB_TOKEN` não consegue apontar uma ref para um commit que muda `.github/workflows/`. Para a `v1` andar nesses casos, crie um GitHub App com **Contents** e **Workflows: Read and write**, instale no repo, guarde o *Client ID* na variável `RELEASE_APP_CLIENT_ID` do repo e a chave no secret `RELEASE_APP_KEY` do environment `release` (com **Deployment branches and tags** limitado às tags `v*`). Sem o App, o run tenta com o `GITHUB_TOKEN` e, se falhar, mostra o comando para mover à mão (`git tag -f v1 v1.x.y && git push -f origin v1`).

Uma versão que quebra quem chama é `v2.0.0`, nunca uma `v1` movida.
