# 0072 · Pareceres, exceções e medição do acervo

Estado · Proposta · 2026-12-24

## Contexto

Uma regra permite devolução, exceto para itens personalizados. Um resumo
omite a exceção. Na referência `f9fa0bf`, rejeitar apenas o resumo bloqueou
o plano e a regra por chave, embora o mapa aprovasse a regra original.
Além disso, o limite de resultados podia esconder um parecer direto.

## Decisão

- Interpretar os alvos em `derivedFrom` e a identidade em `id` e `digest`,
  sempre dentro da visão concedida. `review.references` também contém
  ancestrais. A simples presença nessa lista não define o alvo.
- Uma contestação direta vigente impede aprovação, inclusive de uma
  derivação dependente. Contestar uma confirmação alcança o que ela
  confirmou. Contestar uma refutação não anula a primeira nem duplica
  seu peso. Para substituir uma decisão, republicar seu ID na mesma fonte.
- Se a contestação decisiva ficou indisponível, suspender a aprovação
  sem revelar seu conteúdo. Se uma atualização elimina uma contestação
  de múltiplos alvos por perda de dependência, retirar da visão atual as
  confirmações afetadas que ficariam sem oposição. Exigir nova revisão.
  Preservar a revisão histórica autorizada. Uma atualização explícita
  da própria fonte de pareceres continua substituindo seu conjunto.
- Incluir sinais compactos no orçamento da consulta e manter detalhes
  diagnósticos separados. O piloto `--continuation` só usa saldo para a
  próxima linha de exceção elegível. A relação indica proximidade.
- Observar apenas chamadas encaminhadas à sessão voluntária. Guardar
  somente contagens, estados, duração e identificador aleatório da missão.
  Medir separadamente cobertura de fontes e decisões de agentes.

## Consequências

A proposta muda decisões específicas de confiança e pode exigir nova
confirmação após atualização. Os avisos usam parte do orçamento.
A concessão continua delimitando a visão. Um parecer fora dela não será
revelado. Divergências entre chamados e regras continuam exigindo conferência
antes do planejamento, mesmo quando a regra por chave está confirmada.

Impacto MINOR pela interface opcional. Sem mudança de formato do banco.
Manter a expansão desligada por padrão até obter evidência independente
em missões maiores. Ver [protocolo](../../../evals/experiments/2026-12-24-evolucao-conhecimento.md),
[resultados](../../../evals/results/evolucao-conhecimento.md) e
[operação](../../engenharia/medicao-conhecimento.md).
