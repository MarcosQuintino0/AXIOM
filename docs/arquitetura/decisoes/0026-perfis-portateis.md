# 0026 · Perfis portáteis de skills

Estado · Proposta · 2026-12-18

## Contexto

As 29 skills ficam em um único catálogo. Quem só investiga produtos recebe também as instruções de manutenção do kit. O encaminhamento “Para desenvolver o próprio QA Intelligence, siga a política do projeto” se repete em 15 SKILL.md de uso e em duas referências de `qa-investigar`. Copiar as skills à mão duplicaria o conteúdo e levaria junto as permissões do autor.

## Decisão

O script `scripts/perfis.ts` gera os pacotes a partir da fonte única `skills/` e `docs/` e mantém a classificação: 21 skills de uso, 5 de engenharia (`qa-arquitetura`, `qa-avaliar-skill`, `qa-desenvolver`, `qa-evoluir` e `qa-qualidade`) e 3 restritas de segurança, que ficam fora dos dois pacotes. A geração falha diante de uma skill sem perfil, classificada duas vezes ou ausente. Cada pacote copia as skills e segue os links locais para os documentos permitidos. Os links para conteúdo excluído viram texto simples. `AGENTS.md`, `CONTRIBUTING.md` e as políticas de governança não acompanham os pacotes. O perfil de uso também omite `docs/engenharia`, `docs/governanca` e `docs/arquitetura` e remove o encaminhamento repetido e a indicação de qa-desenvolver em qa-atualizar. A frase de Git somente leitura e a exigência de autorização continuam visíveis. A saída precisa ser uma pasta vazia fora do checkout. O script registra `perfil.json` com o SHA-256 de cada arquivo e os links desvinculados e recusa o pacote se algum link local estiver quebrado.

## Consequências

Mudança compatível e aditiva (MINOR). Os originais, o `package.json` e o catálogo continuam iguais. Uma nova skill exige classificação explícita no script. O pacote de engenharia não autoriza commit, push nem integração. Essas regras continuam só no repositório de origem. Ainda não foi medida a economia de tokens, então nenhuma redução está declarada. Reavaliar a lista de documentos excluídos se aparecerem links desvinculados que façam falta na operação.
