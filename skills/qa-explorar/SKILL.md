---
name: qa-explorar
description: Explorar regras funcionais em uma missão local autorizada com domínios de parâmetros, propriedades, comparações entre execuções e reprodução reduzida.
---

# Exploração funcional

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Leia `qa mission`, `qa actions` e o [contrato de exploração](../../docs/exploracao.md). Identifique o fluxo em escopo e a fonte da regra. Quando houver análise de impacto ou critérios de aceite, associe as hipóteses aos riscos registrados em `qa plan`.

Em missão assistida, com permissão para a mesma entrega, consulte o [critério](../../docs/mapa-cobertura.md#consultar-um-critério) com `product-map criterion` e os [riscos concedidos](../../docs/risco-planejado.md) com `product-map plans`. Uma lista vazia ou com `stale` não comprova ausência de risco. A lista traz referências. Confira o risco na origem, escolha domínios e controles e registre a hipótese no `qa plan` local. Uma tentativa anterior não substitui o controle da campanha. Em avaliação cega, sem concessão ou com material restrito, siga o fluxo local sem consultar o acervo.

Se o controle falhar, registre a diferença e interrompa a comparação. Descreva como restaurar o estado inicial com os mecanismos autorizados do laboratório, por exemplo recarregando a massa sintética original e conferindo identificadores, quantidades e ordem. Se não houver restauração autorizada, solicite uma nova massa. Repita primeiro o controle e só então aplique a variação. Uma variante não executada continua sem cobertura.

1. Escolha operações que exponham estados observáveis. Para cada cenário, escreva a propriedade ou a relação esperada, a fonte da regra e uma explicação alternativa. Inclua um controle que deva passar e indique os domínios válidos para a relação.
2. Use domínios curtos com valores típicos, limites, repetições e combinações relevantes. Para comparar duas variantes, observe ambas e compare o que deve ser preservado. Use preparos como pré-condições e escreva cenários independentes para verificações que não devem bloquear umas às outras.
3. Use `when` para uma verificação adicional que dependa de evidência. Em fluxos assíncronos, observe a ordem de respostas e o estado final. Para recuperação, observe a falha simulada e a operação bem-sucedida após a restauração. Compare com o fluxo regular.
4. Execute `qa explore campanha.json`. Consulte `coverage`, `divergences` e os IDs em `decisions`. Em uma interrupção, retome com a mesma configuração. Use `qa evidence` para examinar a observação original e, quando houver, o replay da reprodução reduzida.
5. Verifique a validade da regra com sua fonte. Registre controles inválidos, erros técnicos, amostras inconclusivas e cobertura parcial no fechamento. Uma divergência reproduzida é candidata a revisão. Preserve a massa e use `repeatable:false` se repetir a operação exigir restauração.
