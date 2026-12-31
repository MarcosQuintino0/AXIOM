# 2026-12-31-identidade-triagem · Seleção de resultados na triagem de automações

Estado · Proposta · 2026-12-31

## Contexto

Uma execução do GitHub pode reunir testes homônimos, novas tentativas e relatórios de vários jobs. Escolher o primeiro registro pelo nome ou associar o log do primeiro job com falha pode levar o QA a investigar o problema errado.

## Decisão

Separar a chave do caso (arquivo e nome dentro da suíte) da leitura de uma execução (projeto, identificador, SHA da suíte, atualização e tentativa quando informada). Conservar o identificador do artefato disponível. Ele identifica a fonte, sem provar a relação com um job ou uma tentativa do teste. Uma linha única permite consultar o relato. Atribuir a causa exige evidência adicional.

Links antigos por nome precisam de uma correspondência única. Em caso de repetição ou leitura desatualizada, manter a lista e explicar a lacuna. Numa reexecução conhecida do GitHub, suspender o uso do JUnit sem vínculo comprovado com a tentativa. Em uma leitura com resultados repetidos, mostrar os registros possíveis sem escolher um deles. O operador pode consultar um job separadamente. Resumir resultados repetidos pela ordem falha, ignorado, passou, sem deduzir cronologia ou multiplicar o crédito de cobertura.

## Consequências

A triagem pode terminar inconclusiva. Uma nova leitura pode exigir nova seleção. Proteger a decisão com testes de homônimos, repetição em ordem inversa e troca de tentativa. A reversão pode restaurar os links anteriores por novo PR, preservando a recusa de associações ambíguas. Os campos de origem são opcionais e não exigem migrar dados persistidos.
