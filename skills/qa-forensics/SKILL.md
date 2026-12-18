---
name: qa-forensics
description: Localizar a primeira divergência comprovável de uma falha funcional já observada, correlacionando requisição, API, persistência e interface com a tentativa de automação.
---

# QA Forensics

Para [testes HTTP](../qa-automatizar-api/SKILL.md), relacione tentativa, ID criado, solicitação, resposta, evento assíncrono e releitura. Uma confirmação de transporte não comprova o estado final. Preserve os erros do ciclo de massa separadamente da primeira divergência de negócio.

**Limites de QA.** Frontend e backend são somente leitura, inclusive por ferramentas e subagentes. Use só o espaço autorizado de QA. Cada operação de Git que publique ou registre alterações exige autorização explícita do usuário para o repositório e a branch. Autorizar commit não autoriza push.

1. Confirme o incidente, a versão, a identidade da tentativa e a fonte independente para cada resultado esperado. Liste os pontos de controle em ordem causal para a mesma ação, mesmo registro e mesmos dados sintéticos.
2. Use as evidências do laboratório local autorizado. Correlacione as observações com a ação e os dados da mesma tentativa. Preserve o frontend e o backend em somente leitura.
3. Registre as observações, as tentativas esperadas e o resultado terminal conforme [o contrato de diagnóstico](../../docs/automacao-diagnostico.md). Diferencie campos ausentes de valores nulos. Só classifique chamadas como concorrentes se houver evidência de sobreposição. Um horário parecido não liga eventos de identidades distintas. Para avaliar persistência, procure uma releitura posterior da mesma entidade. Se ela faltar, deixe o efeito em aberto.
4. Execute `qa automation forensics FILE.json`. Cite o primeiro ponto divergente, seus valores e os checkpoints anteriores conferidos. Se o checkpoint anterior estiver sem evidência ou ambíguo, registre o caso como inconclusivo. Trate instabilidade e tentativas excluídas mesmo quando outra tentativa passou.
5. Se houver interrupção, procure a [etapa registrada pelo Playwright](../../docs/automacao-diagnostico.md#localizar-uma-interrupção-no-playwright). Correlacione a ação, a resposta e a visibilidade do alvo na mesma tentativa. Se faltarem tempos, declare a ordem desconhecida. Preserve a falha original.
6. A primeira captura de um valor novo não marca o momento da mudança. Para a mesma entidade e tentativa, situe ao menos uma mudança depois da última leitura anterior e até a primeira leitura com o novo valor, inclusive. Se o estado puder voltar ao anterior, esse intervalo não identifica a primeira ocorrência. Para afirmar que foi a primeira, exija histórico completo desde o início ou prova de que a mudança é irreversível. Considere a incerteza dos relógios antes de comparar com um prazo. Sem a captura anterior, o início fica desconhecido. Afirme que uma transição precedeu outra só se os intervalos não se sobrepuserem e os tempos tiverem uma referência comum. `sequence` ordena capturas, não transições.
7. Registre hipóteses com o nome de hipótese e a evidência que falta. Um primeiro sintoma comprova onde a expectativa divergiu. Uma afirmação sobre a causa exige prova própria.

Em missão assistida, com permissão para a mesma entrega, consulte o [critério](../../docs/mapa-cobertura.md#consultar-um-critério) com `product-map criterion` e os [riscos concedidos](../../docs/risco-planejado.md) com `product-map plans`. A lista traz referências. Abra o risco concedido na origem. Uma lista vazia ou com `stale` não comprova ausência de risco. Use a hipótese para escolher pontos de controle. Confronte a mesma identidade, massa e tentativa. Se faltar a ordem temporal, mantenha a causa pendente. Registre o diagnóstico na sessão. Em avaliação cega, sem concessão ou com material restrito, siga o fluxo local sem consultar o acervo.

Para desafiar a eficácia da própria spec em versões de contraste, use [qa-test-doctor](../qa-test-doctor/SKILL.md).
