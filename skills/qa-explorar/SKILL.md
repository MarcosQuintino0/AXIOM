---
name: qa-explorar
description: Explorar regras funcionais em uma missão local autorizada com domínios de parâmetros, propriedades, comparações entre execuções e reprodução reduzida.
---

# Exploração funcional

Leia `qa mission`, `qa actions` e o [contrato de exploração](../../docs/exploracao.md). Identifique o fluxo em escopo e a fonte da regra. Quando houver análise de impacto ou critérios de aceite, associe as hipóteses aos riscos registrados em `qa plan`.

1. Escolha operações que exponham estados observáveis. Para cada cenário, escreva a propriedade ou a relação esperada, a fonte da regra e uma explicação alternativa. Inclua um controle que deva passar e indique os domínios válidos para a relação.
2. Use domínios curtos com valores típicos, limites, repetições e combinações relevantes. Para comparar duas variantes, observe ambas e compare o que deve ser preservado. Use preparos como pré-condições e escreva cenários independentes para verificações que não devem bloquear umas às outras.
3. Use `when` para uma verificação adicional que dependa de evidência. Em fluxos assíncronos, observe a ordem de respostas e o estado final. Para recuperação, observe a falha simulada e a operação bem-sucedida após a restauração. Compare com o fluxo regular.
4. Execute `qa explore campanha.json`. Consulte `coverage`, `divergences` e os IDs em `decisions`. Em uma interrupção, retome com a mesma configuração. Use `qa evidence` para examinar a observação original e, quando houver, o replay da reprodução reduzida.
5. Verifique a validade da regra com sua fonte. Registre controles inválidos, erros técnicos, amostras inconclusivas e cobertura parcial no fechamento. Uma divergência reproduzida é candidata a revisão. Preserve a massa e use `repeatable:false` se repetir a operação exigir restauração.
