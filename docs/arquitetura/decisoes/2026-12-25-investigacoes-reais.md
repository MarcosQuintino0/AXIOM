# 2026-12-25-investigacoes-reais · O agente escreve os casos e o motor executa

Estado · Proposta · 2026-12-25

## Contexto

Na [central de investigações](2026-12-25-central-investigacoes.md), o plano e os casos vêm do catálogo e a IA só aconselha. O proprietário quer avaliar o trabalho real dos agentes no Mercado Demo: análise, impacto, casos propostos por eles, execução e revisão independente. Dar ferramentas ao cliente abriria acesso ao computador. Deixar o agente relatar o resultado trocaria a prova por um texto.

## Decisão

- **Modo separado.** A equipe ganha `mode: 'agents'`, fixado na tentativa. Sem ele, a simulação não muda. Um modo nunca substitui o outro: sem resposta válida, a tentativa termina sem conclusão e mostra o motivo.
- **Duas autorizações locais.** São necessárias `AXIOM_AGENTS=1` e `AXIOM_REAL_MISSIONS=1`, além da escolha em cada investigação. Os tetos originais por chamada e por investigação foram [retirados](2026-12-26-esforco-sem-tetos.md).
- **Linguagem fechada.** O agente descreve cada caso com quatro ações e onze verificações do laboratório sintético. O motor valida, executa, repete a falha com dados novos e lê o valor observado nos registros. O agente escreve apenas o valor esperado, apoiado em regra aprovada ou critério de aceite.
- **O agente só rebaixa.** Executor e revisor podem levar um resultado a "sem conclusão". Nenhum deles transforma algo em aprovado ou reprovado.
- **Revisão em duas chamadas.** Na primeira, o revisor recebe só as fontes e escreve casos próprios. O motor executa esses casos e repete os escolhidos. Na segunda, ele lê os registros, sem a opinião dos executores. Uma falha que só ele encontrou impede a aprovação.
- **Cliente isolado.** O Claude Code roda sem shell, ferramentas, MCP, personalizações e sessão gravada, em pasta vazia e descartável. O texto vai por stdin como dado não confiável. O esforço é médio, com Opus 5.6 na coordenação e Sonnet 5.6 nas demais funções. O Codex fica fora deste modo.
- **Resposta preservada.** O texto integral, inclusive o recusado, fica no banco com SHA-256, modelo, sessão, duração e custo informado. As instruções enviadas não são gravadas. Uma resposta recebida é reutilizada depois de uma queda. Uma perdida é pedida de novo, e uma recusada pode ser corrigida uma vez pelo mesmo agente.

## Consequências

Impacto MINOR compatível. Duas tabelas novas são criadas na abertura, e as tentativas anteriores continuam legíveis.

O agente só testa o que a linguagem descreve. Um cenário fora dela aparece no impacto como não testável. Uma verificação mal escrita pode gerar uma falha falsa. No perfil Leve, só o próprio executor a contesta, e por isso o resultado declara a falta de revisor.

A base do laboratório fica reservada durante as chamadas feitas nas etapas de execução e revisão. Outra investigação na mesma base espera mais tempo.

A suíte usa um provedor falso com o laboratório verdadeiro da ferramenta. Ela comprova o motor e não mede a qualidade dos agentes. Reveja esta decisão depois que o proprietário avaliar as primeiras respostas reais. Levar o modo a um produto real exige outra decisão.
