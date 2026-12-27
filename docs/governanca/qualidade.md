# Critérios de integração

| Mudança | Evidência antes de integrar |
|---|---|
| Texto isolado | Conferência das instruções e links. O próprio autor pode revisar. |
| Correção | Reprodução anterior, teste direcionado, CI obrigatória do PR e revisão independente. |
| Skill | Validação do contrato, pedido que deve ativá-la e outro que não deve, simulação funcional e revisão independente. |
| Arquitetura ou processo | Cenário válido e tentativas inválidas, compatibilidade, comparação anterior, CI obrigatória do PR e revisão independente. |
| Descoberta de defeitos | Acrescente [experimento controlado](experimentos.md) quando o comportamento de descoberta mudar, mesmo em correção. |

## Validação local e fechamento

No desenvolvimento da AXIOM, execute os testes afetados e rode `npm run antes-de-enviar` antes do push. Não execute a suíte completa localmente. Isso inclui `npm run check`, `npm test`, `npm run test:all`, `npm run test:parallel`, `npm run gates:test`, `npm run gates:release` e outros comandos que rodam todos os testes, como `npm run coverage`. A regra se aplica à própria ferramenta. Preserve as provas de aceitação dos produtos e as avaliações específicas de cada mudança.

Aguarde os controles obrigatórios do PR e a revisão do SHA atual antes de integrar. Após o merge, siga a [conferência de entrega](branches.md#conferência-de-entrega) e registre o estado observado, inclusive falhas ou ausência de informação. Encerre sem esperar o fim da suíte completa da develop. O comando de integração continua verificando a última execução completa concluída antes de aceitar outro PR.

## Como a CI decide o que rodar

Cada PR roda os testes ligados à mudança. A suíte completa roda depois de cada merge na develop, no Linux e no Windows, e grava o que cada arquivo de teste usa. O trabalho Plano compara essa gravação com o que está sendo testado, usando o script da base do PR, para o próprio PR não relaxar a regra.

| Momento | Linux | Windows |
| --- | --- | --- |
| PR, rascunho ou pronto | Estática, testes escolhidos e cobertura das mudanças | Os mesmos testes, sem a análise estática, só com o rótulo `pronto-para-integrar` e fora do rascunho |
| PR que muda pacotes, `tsconfig*`, CI, executor de testes ou cópia do build, PR para main, ou sem gravação válida | Suíte completa | Suíte completa |
| Depois de cada merge na develop | Suíte completa e gravação | Suíte completa e gravação |

Um teste entra na escolha quando usou um arquivo alterado, listou uma pasta onde algo apareceu ou sumiu, é novo ou inicia um processo que a gravação não acompanha. Na dúvida, roda tudo. A [decisão](../arquitetura/decisoes/2026-12-25-ci-testes-da-mudanca.md) explica a gravação e os limites.

As partes são equilibradas pelos tempos de `quality/test-times.json`. Depois de baixar os manifestos de uma execução completa da develop, atualize a tabela com `npm run ci:tempos -- PASTA`, principalmente quando entrarem testes lentos. Um arquivo mais longo que a média das partes define a espera, qualquer que seja a divisão. No Windows, os arquivos temporários dos testes ficam no disco de trabalho do executor. A [decisão do caminho crítico](../arquitetura/decisoes/2026-12-27-ci-caminho-critico.md) registra as medições e o que ainda precisa ser confirmado.

Cada workflow termina em uma aprovação, `Aprovação` e `Aprovação Windows`. O Windows só exige a análise estática no modo completo. Ela falha se um trabalho exigido falhar, for cancelado, pulado ou não existir, ou se algum arquivo de teste do plano não rodar exatamente uma vez, sem testes pulados. Se a última execução completa da develop falhou, `npm run integrar` recusa novos merges até o conserto. Antes de integrar, coloque o rótulo `pronto-para-integrar` no PR. A execução no Linux mede a [cobertura das mudanças](../engenharia/cobertura.md). Confira o [relatório de verificações](../engenharia/controles.md). O validador das skills confere nomes, descrições em uma linha, corpos e links locais das entradas e da governança. O conteúdo funcional precisa ser exercitado.

Revise os [limites de engenharia](../engenharia/qualidade.md) e as responsabilidades de cada arquivo. Confira se a alteração preserva a força dos testes, das validações de entrada e do fluxo de CI. O registro de dívida só pode diminuir após sua adoção.

Outro agente recebe o pedido, o diff e a revisão exata. Deve conferir riscos, limites de autorização, falhas, testes frágeis e documentação. O agente revisor só lê e informa achados com arquivo, impacto e condição de reprodução. Corrija pendências, repita os testes relevantes e peça nova revisão do que mudou. Um agente sem contexto anterior é preferível em comparações cegas.

O responsável registra tentativas vazias e falhas de infraestrutura. Não contabilize como aprovados casos ignorados ou que não foram executados. A aprovação da CI não comprova ganho de qualidade de uma estratégia de investigação.
