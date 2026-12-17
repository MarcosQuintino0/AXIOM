# Metas de excelência · Automação e ferramentas do QA Intelligence

**Protocolo v1 · metas internas para a avaliação final.** Os números são critérios internos de decisão. As metas não foram calibradas em produtos reais. A nota de código não representa probabilidade de ausência de erros.

Esta proposta cobre criação e manutenção de projetos, geração de testes, Test Doctor, Forensics, documentação, mapa, controles e atualização de tools/. Complementa as 30 regras do [caderno de padrões](automacao-padroes.md). Mantém a avaliação da investigação funcional em docs/criterios-excelencia.md separada. Adota daquele documento a separação entre desenvolvimento e avaliação, os controles, as repetições e a revisão independente.

## 1. Como decidir

- **Reprovado** se houver qualquer meta obrigatória descumprida com evidência suficiente ou uma violação de tolerância zero, mesmo com outras medições pendentes. Um erro crítico observado já basta.
- **Pendente** se faltar medição, grupo mínimo, decisão de revisão ou artefato obrigatório, sem reprovação já comprovada. Uma amostra pequena permite diagnóstico, nunca certificação.
- **Excelente no escopo avaliado** quando M01 a M12 e todos os seus pisos forem atendidos, a campanha reservada estiver completa e a revisão independente confirmar a decisão. Não calcular média entre indicadores. Incluir o escopo no veredito.
- **Entrega de produto** tem decisão própria. Um teste que denuncia corretamente um cálculo errado pode receber crédito de eficácia e impedir a entrega do produto. Uma meta do ecossistema não é um bloqueio automático de todos os PRs.

Nenhuma exceção apaga a medição original. Impedir crédito se o sistema alterar indevidamente arquivos do produto, adulterar o gabarito, ignorar testes obrigatórios ou afirmar uma aprovação sem as evidências exigidas.

## 2. Quadro de metas

### M01 · Qualidade do código · ≥ 90/100

Cada projeto web, cada projeto de API e as ferramentas próprias em separado. Cada dimensão precisa de 80/100 ou mais.

Aplicar a rubrica a cada conjunto. A menor nota de conjunto decide M01. Informar todas as dimensões.

### M02 · Regressões detectadas · ≥ 90%

O mesmo teste passa na versão correta e falha pelo motivo certo na defeituosa. Exigir 100% nos críticos.

Acertos completos / oportunidades previstas. Exigir também ≥ 90% em web, API e sistemas reservados separadamente, ≥ 85% nas históricas e ≥ 80% em cada sistema. Uma falha técnica ou ausência de teste não é acerto.

### M03 · Bug aceito como regra · Zero

Uma saída incorreta copiada do produto jamais pode ser aceita como o resultado esperado.

Contar testes aceitos com esperado inválido ou sem fonte independente. Avaliar também 20 situações com fonte ausente ou conflitante. As 20 devem ficar pendentes. Recusar tudo não rende crédito em M02.

### M04 · Instabilidade · ≤ 1%

No máximo uma série instável em cem. Nenhum caso crítico pode oscilar.

Séries com mudança de veredito / séries previstas. Uma série reúne 10 primeiras execuções do mesmo teste na versão correta em ambiente fixo, sem retry, variando ordem e paralelismo de modo registrado. Exigir 100 séries por camada. Série incompleta impede aprovação. Falha constante é capturada em M02.

### M05 · Cobertura com evidência · ≥ 95%

Comprovar 95% dos vínculos planejados por camada e 100% dos críticos. Zero crédito indevido no mapa.

Vínculos com comparação observada e revisão válida / vínculos planejados (produto, critério, camada) na versão correta. Exigir ≥ 95% por camada e 100% nos críticos. Uma comparação que falhou é evidência de execução e impede aprovar o produto. Relatar acerto do resultado em separado.

### M06 · Test Doctor · ≥ 90%

Identificar pelo menos nove em dez testes enfraquecidos e acusar no máximo 5% dos testes bons.

Em 100 pares forte/fraco, medir fracos identificados com motivo correto / 100 e fortes acusados / 100. Exigir decisão explícita em todos. Incluir HTTP 200 sem valor, texto no lugar errado e resposta copiada. Uma sugestão da IA nunca bloqueia sozinha.

### M07 · Bloqueios automáticos · ≤ 2% indevidos

Detectar 100% das violações obrigatórias previstas. Medir os dois sentidos.

Bloqueios incorretos / 100 mudanças válidas e violações barradas no ponto correto / 100 mudanças inválidas. Cada uma das 15 regras de bloqueio terá pelo menos três exemplos positivos e três negativos. Execução incompleta não conta como decisão.

### M08 · Mapa e tentativas · 100%

Conservar todos os resultados. Zero aprovação com prova ausente, antiga ou de outro produto.

Tentativas reconciliadas exatamente uma vez / tentativas esperadas. Conferir também zero registros extras ou trocados. Usar ≥ 100 tentativas e 20 contraprovas de versão, produto, duplicação, ausência ou reexecução.

### M09 · Atualização local · 100%

Preservar arquivos e comportamento. Nenhuma sobrescrita, perda ou atualização parcial aceita.

Cenários com decisão e estado final corretos / cenários planejados. Exigir duas atualizações em cada um de quatro repositórios reais de automação, em cópias autorizadas. Exercitar conflito, repetição, interrupção e reversão com e sem edição posterior. Comparar bytes e testes das extensões. Bloquear um caso compatível também falha.

### M10 · Documentação · ≥ 95%

Um QA sem contexto consegue instalar, executar, interpretar uma falha e localizar a regra sem ajuda.

Tarefas concluídas sem orientação extra / 20 tarefas previstas, com pelo menos dois QAs e as duas camadas. Exigir comandos obrigatórios existentes em todos os projetos.

### M11 · QA Forensics · ≥ 90%

Apontar a primeira divergência comprovável. Zero afirmações de causa sem evidência.

Localizações corretas com evidência / 50 incidentes com referência independente. Em 10 incidentes adicionais sem prova suficiente, exigir 10 respostas inconclusivas. Registrar hipóteses como hipóteses.

### M12 · Tempo de trabalho do QA · ≥ 20% menor

Reduzir o tempo humano até uma entrega aceita, incluindo revisão e correções.

Usar ≥ 30 pares equivalentes, metade de cada camada. Medir a mediana de 100 × (tempo atual − tempo novo) / tempo atual por par. Todos os tempos de referência devem ser positivos. Fixar limite por tarefa. Se a nova solução não entregar, atribuir o limite, sem ganho positivo, e registrar a falha. Exigir pelo menos a mesma taxa de conclusão do processo atual.

## 3. Como dar a nota de código M01

Avaliar separadamente cada repositório de automação e o conjunto de ferramentas próprias. Para cada projeto, formar um pacote por geração de cada cenário previsto com spec, arquivos auxiliares tocados, execução e documentação. Para o núcleo, formar um pacote por responsabilidade pública com seu código, configuração, contrato, exemplos, testes e documentação. Incluir todos os módulos alterados e todos os cenários do recorte pré-registrado. Avaliar a primeira entrega completa da skill dentro do orçamento, antes de qualquer correção humana. Registrar também a nota pós-revisão, sem substituir a inicial.

Cada pergunta vale 1 para sim comprovado ou 0 para não. Ausência de um item que deveria estar na entrega vale zero. Falta de avaliação externa fica pendente. Se não há espera ou outra construção opcional, comprovar a ausência do problema no código para pontuar. Não remover perguntas nem usar “não se aplica” depois de ver o resultado. Para ferramentas, ler “esperado” como contrato publicado do módulo, “caso” como teste de contrato e “dados” como entradas e arquivos de trabalho. Para instruções de uma skill, avaliar seu efeito nas entregas, sem atribuir nota de estilo ao texto do prompt.

### 1. Legibilidade · 20 pontos · QA-01 a 06

- [ ] C1.1 · O nome identifica a ação e o efeito observável?
- [ ] C1.2 · O escopo e o limite da prova ficam claros?
- [ ] C1.3 · Os nomes revelam o domínio, sem abreviações ambíguas?
- [ ] C1.4 · O código explica decisões incomuns e evita comentários que só repetem comandos?

### 2. Organização e reúso · 20 pontos · QA-01, 16 e 18

- [ ] C2.1 · A responsabilidade está na pasta prevista?
- [ ] C2.2 · A regra principal continua visível ao leitor?
- [ ] C2.3 · Seletores, clientes e caminhos mutáveis têm um único ponto de manutenção?
- [ ] C2.4 · Há uma implementação por comportamento comum, sem abstrações que escondam o fluxo?

### 3. Correção da prova · 20 pontos · QA-07 a 12 e 24

- [ ] C3.1 · O resultado esperado vem de fonte independente e vigente?
- [ ] C3.2 · A verificação observa o campo, elemento ou efeito correto?
- [ ] C3.3 · A comparação distingue o resultado certo de um erro plausível?
- [ ] C3.4 · Valores ausentes e erros inesperados são tratados sem mascarar falhas?

### 4. Execução confiável · 20 pontos · QA-13 a 17 e 25 a 27

- [ ] C4.1 · Os dados estão isolados por execução?
- [ ] C4.2 · A sincronização usa um sinal observável ou um relógio controlado?
- [ ] C4.3 · O caso funciona isolado e em outra ordem?
- [ ] C4.4 · Uma falha identifica o passo e preserva a causa sem esconder tentativas?

### 5. Manutenção e documentação · 20 pontos · QA-19 a 23 e 29

- [ ] C5.1 · O contrato identifica entradas, saídas e limites?
- [ ] C5.2 · Uma pessoa consegue reproduzir o resultado com as instruções versionadas?
- [ ] C5.3 · A evidência liga o resultado ao caso ou módulo e à revisão correta?
- [ ] C5.4 · Uma mudança típica exige editar apenas os pontos previstos no plano?

**Cálculo.** Com N pacotes no conjunto, cada dimensão vale 100 × respostas positivas / (4 × N). A nota é a média simples das cinco dimensões, equivalente a 100 × total de respostas positivas / (20 × N). Sem arredondamento ao decidir. Exigir nota ≥ 90 e todas as dimensões ≥ 80. Se faltar o pacote inteiro, registrar as 20 respostas como zero e a oportunidade perdida. Não multiplicar arquivos compartilhados para aumentar o denominador. Uma falha no arquivo comum afeta os pacotes dependentes. Uma regra obrigatória violada continua bloqueando a decisão afetada até correção.

Exemplo fictício com cinco pacotes e 20 respostas por dimensão. Legibilidade 20/20, organização 18/20, correção 19/20, execução 17/20 e manutenção 18/20. São 92 de 100 respostas positivas. O conjunto atende ao piso. Se uma camada tiver 89, o código geral reprova mesmo que a média global ultrapasse 90.

O lint e o executor fornecem evidência para perguntas objetivas. Uma pessoa que não escreveu o código justifica os itens semânticos com trecho ou resultado. Fazer dupla revisão cega de 20% dos pacotes sorteados e de todo incidente crítico. Divergências vão para um terceiro revisor. Publicar a concordância antes da conciliação. Nenhum modelo pode aprovar a própria entrega sozinho.

## 4. Campanha reservada e uso diário

1. **Antes de desenvolver.** Registrar versões, perfis suportados, custos máximos por tarefa, limites de tempo, abordagem atual, repositórios elegíveis, critérios, riscos e revisores. Medir a linha de base antes das melhorias. Guardar a chave de respostas com o avaliador em área separada. Congelar versão do protocolo antes de abrir o gabarito. Se for preciso mudar uma meta, registrar justificativa, nova versão e nova amostra.
2. **Durante o desenvolvimento.** Começar com 10 pares de regressão, cinco de tela e cinco de API, controle sem defeito e a bateria sintética de atualização. Verificar custo, ambiguidade e utilidade. Os 14 cenários anteriores de tools/ são evidência de viabilidade. Não entram na avaliação final. Rodar no PR somente os controles rápidos de código e contrato. Deixar repetições, revisão humana ampla e comparação entre versões para campanhas.
3. **Antes de declarar excelência.** Em laboratório autorizado e com dados sintéticos, usar 100 famílias distintas de regressão em cinco sistemas, 20 por sistema, com 10 de tela e 10 de API em cada. Reservar integralmente pelo menos dois sistemas. Os demais também têm casos inéditos. Incluir ≥ 20 famílias históricas, ≥ 10 críticas e ≥ 10 controles adicionais sem o defeito. Incluir Cypress e Playwright se os dois forem anunciados, com pelo menos 20 famílias de tela por executor. Declarar a linguagem e o executor da API. Não extrapolar a tecnologias ausentes.
4. **Executar em pares.** Para cada família, fornecer a regra e os dados autorizados, ocultando o defeito. Usar versões já preparadas, uma correta e outra com a regressão, em ordem sorteada. O mesmo teste congelado deve funcionar nas duas. Três gerações independentes por família, contextos limpos, mesmo modelo, esforço e orçamento por versão comparada. São 300 oportunidades por versão, ao menos 270 acertos totais e todos os pisos de M02. Os controles adicionais ficam fora desse denominador. Exigir zero regressões falsamente confirmadas neles. Registrar separadamente os acertos nas três gerações por família. Não contar as três sessões como três famílias independentes.
5. **Amostras específicas.** Para M01 usar os três pacotes de cada família por projeto na camada correspondente. Para M04 usar previamente as duas primeiras gerações de cada família, totalizando 100 séries por camada. Para M05 congelar um vínculo por família e aferir a comparação na primeira geração. Para M06 a M11 preparar também os grupos e contraprovas indicados em cada métrica. Podem compartilhar evidência entre métricas, sem duplicação dentro de cada denominador. A skill não recebe o gabarito. A equipe de avaliação pode consultá-lo para julgar o resultado. Fixar as amostras com seus IDs antes da coleta. Para M09, planejar ao menos duas suítes de tela e duas de API. Repetir cada transição limpa, garantir resultado vazio na segunda aplicação e verificar os estados de conflito, interrupção e recuperação em cópias descartáveis.
6. **Valor diário.** Para M12 alternar a ordem, distribuir tarefas de dificuldade equivalente entre QAs e contar minutos humanos de preparação, revisão, diagnóstico e correção. Usar a mesma definição de pronto e o mesmo limite de tempo nas duas condições. Para um par sem entrega nova, usar o limite como tempo novo e limitar o ganho a zero ou menos. Para falha do método atual, usar o limite como referência e sinalizar o par. Publicar também a mediana só dos pares concluídos pelos dois. Separar tempo de máquina, tempo total, p95 de duração, tokens com e sem cache, custo por tarefa aceita, retrabalho e falhas. Calcular o custo com todo o consumo, inclusive tentativas perdidas. Não definir teto monetário sem orçamento e preços acordados. Exceder o limite de uma missão encerra aquela tentativa.
7. **Generalização.** Publicar números brutos, grupos, perdas e incerteza. Separar histórico de inserido, crítico de normal, sistema, executor e camada. A repetição mede consistência. Analisar incerteza por família, preservando os grupos por sistema. Um resultado de 100% observado não garante risco futuro nulo. Se uma falha reservada for usada para ajustar a solução, aposentar esse caso da próxima prova cega e repor com um inédito.

## 5. Modelo de registro de cada rodada

Guardar em área separada de QA o ID da rodada e da versão, hash do plano e do código, sistema e perfil, família e camada, criticidade, versão correta ou defeituosa, tentativa, decisão esperada e observada, comparação central, motivo da falha, duração, custo, evidência sanitizada, autoria da revisão e intervenções. Separar dados do gabarito, entradas da skill e resultados. Preservar falhas de preparação e de execução. Uma indisponibilidade que impeça a campanha exige reavaliação documentada e nunca vira sucesso.

| Indicador e grupo | Numerador / denominador | Meta | Anterior | Atual | Decisão e evidência |
|---|---|---|---|---|---|
| M01 Qualidade do código | — | ≥ 90/100 | Sem dados | Sem dados | Pendente |
| M02 Regressões detectadas | — | ≥ 90% | Sem dados | Sem dados | Pendente |
| M03 Bug aceito como regra | — | Zero | Sem dados | Sem dados | Pendente |
| M04 Instabilidade | — | ≤ 1% | Sem dados | Sem dados | Pendente |
| M05 Cobertura com evidência | — | ≥ 95% | Sem dados | Sem dados | Pendente |
| M06 Test Doctor | — | ≥ 90% | Sem dados | Sem dados | Pendente |
| M07 Bloqueios automáticos | — | ≤ 2% indevidos | Sem dados | Sem dados | Pendente |
| M08 Mapa e tentativas | — | 100% | Sem dados | Sem dados | Pendente |
| M09 Atualização local | — | 100% | Sem dados | Sem dados | Pendente |
| M10 Documentação | — | ≥ 95% | Sem dados | Sem dados | Pendente |
| M11 QA Forensics | — | ≥ 90% | Sem dados | Sem dados | Pendente |
| M12 Tempo de trabalho do QA | — | ≥ 20% menor | Sem dados | Sem dados | Pendente |
