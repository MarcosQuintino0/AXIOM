# 0002 · Entrega verificável na develop

Estado · Aceita · 2026-12-16

## Contexto

O cadastro de conhecimento e a automação de API ficaram espalhados por quatro worktrees. Um pedido de merge no fim de cada sessão dependeria de o proprietário lembrar de cada pasta.

## Decisão

Complementamos a [integração pelo agente](0001-integracao.md). Dentro de `MarcosQuintino0/QA-inteligence`, o agente pode registrar e enviar o próprio trabalho sem pedir autorização. Usa uma branch temporária e conduz o PR até a integração na develop. Em outros projetos, commit e push exigem autorização explícita por operação, repositório e branch.

O agente compara o SHA revisado ao SHA do PR, identifica o commit integrado e confirma sua presença em `origin/develop` após atualizar as referências. Em bloqueio, mantém o trabalho recuperável e registra a pendência. Veja o [procedimento](../../governanca/branches.md).

## Consequências

O proprietário recebe um resultado verificável. O inventário local identifica alterações que a CI remota não enxerga. A consulta depende de referências locais atualizadas e não decide quais arquivos descartar. A primeira aplicação reuniu os [PRs de API](https://github.com/MarcosQuintino0/QA-inteligence/pull/25) e de [conhecimento](https://github.com/MarcosQuintino0/QA-inteligence/pull/26). Reavaliar se entregas continuarem perdidas ou se a equipe passar a trabalhar em vários clones.
