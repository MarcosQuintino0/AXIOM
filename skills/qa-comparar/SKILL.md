---
name: qa-comparar
description: Comparar duas versões locais autorizadas com Playwright e verificar diferenças de comportamento, dados, acessibilidade, responsividade e imagem.
---

Com `QA_PRODUCT_REGISTRY` em missão funcional, use a [entrada por produto](../../docs/produto.md) se o pedido ainda não foi preparado. Se já recebeu o fluxo, aproveite as referências e passe evidências e lacunas à próxima etapa.

# Comparar versões

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Confirme a versão da missão, a origem local da candidata e a massa sintética isolada. Use `comparison.targets` na missão, confira a versão servida com `comparison.versionCheck` quando houver um endpoint e registre como repor o estado inicial. Acrescente precondições observáveis antes de mutações.

Use `qa compare comparacao.json` conforme [o contrato de comparação](../../docs/comparacao.md). Se houver um experimento local relevante, informe seu ID em `replay`. Nomeie os requisitos de preservação e os resultados previstos para mudanças intencionais. Escolha as larguras que cobrem o risco e descreva a região de interesse quando a verificação visual exigir uma área específica.

Consulte o resultado por largura e por verificação. Registre a observação, a fonte do esperado, as repetições e o ID da comparação. Trate oscilações, ausência de oráculo e problemas de massa ou infraestrutura como inconclusivos. Use `qa compare` para listar o histórico e `qa compare consulta.json` com `{"id":"C1"}` para validar as evidências registradas.

Em missão assistida, com permissão para a mesma entrega, consulte o [critério](../../docs/mapa-cobertura.md#consultar-um-critério) com `product-map criterion` e os [riscos concedidos](../../docs/risco-planejado.md) com `product-map plans`. A lista traz referências. Abra o risco concedido na origem e trate-o como hipótese. Uma lista vazia ou com `stale` não comprova ausência de risco. Confira a versão servida de cada lado antes de comparar e registre o resultado na sessão. Sem essa confirmação, mantenha a conclusão pendente. Uma prova da linha de base não vale para a candidata. Em avaliação cega, sem concessão ou com material restrito, siga o fluxo local sem consultar o acervo.
