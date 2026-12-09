# Testes

Vale para todo repositório em que as instruções globais do Nadai apontam para cá (Claude e Codex, nas três máquinas). Exceções ficam no `CLAUDE.md` do projeto. Leia antes de escrever, mudar ou apagar um teste.

A pergunta de todo teste: **quando ele falha, alguém acha um bug ou só atualiza o teste?** Teste que só muda junto com o código que vigia não protege nada e não entra.

## O que entra

1. **Regra pura.** Lógica sem I/O: o que uma função devolve para uma entrada, com as bordas. É o mais barato e o mais preciso.
2. **Contrato.** O que outro código consome: o formato de um endpoint, o schema de uma configuração, o nome de um status, um texto de que alguém depende. Um teste por promessa.
3. **Integração na borda.** O código falando com o mundo por um fake ou um runtime local (HTTP, banco, arquivos). Por borda: o caminho feliz, a recusa e uma falha, não todas as combinações.
4. **Invariante do repositório.** Uma regra sobre o código todo que o lint não expressa. Um teste por regra, que varre tudo e nomeia cada violação, nunca um teste gerado por arquivo ou por tela.
5. **Fumaça.** O build de verdade sobe e o fluxo principal funciona de ponta a ponta. De um a três fluxos, fora do PR quando demora.

**Não entra: teste que fixa a implementação.** Ler a configuração interna de um componente, props de estilo, chaves de token ou a árvore renderizada, ou comparar linha a linha com um protótipo. Ele quebra a cada mudança visual e não acha bug. O que a pessoa sente (o que um toque faz, o que o leitor de tela anuncia, o que fica desligado) é regra pura ou contrato, e fica.

O que cada tipo de repositório costuma ter:

| Repositório | Tem | Costuma pular |
|---|---|---|
| Biblioteca, workflow reutilizável, CLI, servidor MCP | regra pura, contrato, uma integração por borda | fumaça além de um run |
| App mobile ou web | regra pura, invariante, fumaça; teste de componente só para comportamento e acessibilidade | teste de implementação, invariante por arquivo |
| API | integração por endpoint, regra pura | mocks das próprias camadas |
| Site estático | build, checagem de links; diff visual se a aparência importa | teste unitário de markup |
| Scripts e ferramentas | os casos que destroem ou pulam algo em silêncio | o caminho feliz de uma linha só |

## Estado com vários eventos

- Estado que mais de um evento muda (resposta do servidor, toque, troca de conta, resposta atrasada) vive numa função pura `(estado, evento) → estado`, num lugar só.
- Essa função é provada por **um teste em tabela** (`it.each` / `test.each`): uma linha por caso, com o evento, o estado antes e o estado depois. Caso novo é uma linha nova, não um teste novo.
- **Não entra um teste da tela inteira por combinação de eventos.** Na tela, um teste por comportamento ou por regra de acessibilidade, não por caso.
- Teste não conta pedidos de foco nem anúncios caso a caso. A regra de foco e de anúncio também é uma linha da tabela.

## Como aplicar

- **Só entra teste que o CI do repositório roda.** Nos repositórios deste CI, é o script `test` do `ci-node.yml` ou os `comandos` do `ci-python.yml`. Teste fora dele não protege o PR.
- Um teste por comportamento, pela porta de entrada dele. Estenda um arquivo de teste antes de criar outro. Comportamento removido leva os testes junto.
- Todo teste novo diz o seu tipo (no teste ou no PR). O que não cabe em nenhum fixa a implementação.
- Número não é medida; tipo é. Centenas de regras puras é saudável; cinquenta testes de implementação não.
- **Sinal para a revisão:** um PR com mais de duas linhas de teste por linha de lógica quase sempre tem permutação ou teste de implementação. A revisão confere e corta.
- Teste que o `CLAUDE.md` do repositório nomeia (cópia fixada, checagem de deriva, guarda) é contrato ou invariante, e fica.
- Suítes existentes só são enxugadas quando o dono abre uma limpeza: um arquivo por mudança, e uma quebra proposital prova que o que ficou ainda pega o que o removido pegava.
