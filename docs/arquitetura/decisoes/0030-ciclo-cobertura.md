# 0030 · Ciclo de cobertura revalidado por SHA

Estado · Proposta · 2026-12-18

## Contexto

Um achado revisado passa por investigação, automação e reteste, muitas vezes em sessões diferentes. Um registro textual de que existe cobertura pode sobreviver à evidência que o sustentava. Uma spec que só confere HTTP 200 também parece cobrir uma exclusão que não remove o registro.

## Decisão

O [ciclo de cobertura](../../ciclo-cobertura.md) liga achado, critério, spec e caso por referências ao original. Cada prova é um ponteiro de missão e sessão para o SHA-256 de um manifesto `ForensicsInput`. A sessão que consulta fornece os bytes. `resolveCoverage` confere o SHA, valida o manifesto e executa o Forensics existente. Depois recalcula as asserções pelas comparações do trace. O ledger não guarda veredito.

A cobertura é `covered` apenas com duas provas aceitas em entregas diferentes. Na versão defeituosa, o efeito diverge primeiro e a spec falha nessa asserção. Na versão corrigida, a spec passa e assere o efeito e o controle de outro registro antes e depois. Uma prova revogada, indisponível, alterada, incompleta, interrompida ou de outra spec nunca conta. Um plano nunca conta como execução. Sem execução válida, o veredito é `unknown`. Com execução sem contraste, o veredito é `not-demonstrated`.

## Consequências

A mudança adiciona uma API de biblioteca sem alterar a CLI nem os contratos de `types.ts` (MINOR). A revogação depende do ledger que a sessão recebe. O módulo não autentica quem revogou. A entrada de CI (`normalizeCi`) será ligada em teste separado. O vínculo com o Test Doctor e o mapa de cobertura continua indireto. Reavaliar quando houver mais de um efeito ou controle por critério.
