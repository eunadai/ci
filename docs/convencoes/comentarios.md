# Comentários no código

Vale para todo repositório em que as instruções globais do Nadai apontam para cá, em código novo ou mudado. Exceções ficam no `CLAUDE.md` do projeto.

- **O padrão é não comentar.** O código, com bons nomes, diz o que faz. Não escreva o que a linha seguinte faz.
- **Comente só quando for mesmo necessário:** um porquê que o código não mostra e que alguém erraria sem ele (um limite de uma API, um bug de terceiro contornado, uma ordem que não pode mudar).
- **No máximo 3 linhas.** Precisou de mais, o código está difícil de ler: troque nomes ou divida a função.
- **Nunca conte a história.** Nada de ticket, PR, commit, data, nome de pessoa ou de agente, rodada de revisão («revisão S2»), «antes era…» ou «PR 1c». A história fica no commit e no PR.
- **Não repita o código nem o texto da tela.** Um bom nome vale mais que um comentário.
- **Comentário velho é bug.** Quem muda o código ajusta ou apaga o comentário que deixou de ser verdade.
- Código que já existe só é limpo quando o dono abre uma limpeza, um arquivo por mudança.
