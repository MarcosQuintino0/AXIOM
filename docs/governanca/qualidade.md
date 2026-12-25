# Critérios de integração

| Mudança | Evidência antes de integrar |
|---|---|
| Texto isolado | Conferência das instruções e links. O próprio autor pode revisar. |
| Correção | Reprodução anterior, teste direcionado, suíte completa e revisão independente. |
| Skill | Validação do contrato, pedido que deve ativá-la e outro que não deve, simulação funcional e revisão independente. |
| Arquitetura ou processo | Cenário válido e tentativas inválidas, compatibilidade, comparação anterior, suíte completa e revisão independente. |
| Descoberta de defeitos | Acrescente [experimento controlado](experimentos.md) quando o comportamento de descoberta mudar, mesmo em correção. |

## Como a CI decide o que rodar

Cada PR roda os testes ligados à mudança. A suíte completa roda depois de cada merge na develop, no Linux e no Windows, e grava o que cada arquivo de teste usa. O trabalho Plano compara essa gravação com o que está sendo testado, usando o script da base do PR, para o próprio PR não relaxar a regra.

| Momento | Linux | Windows |
| --- | --- | --- |
| PR, rascunho ou pronto | Estática, testes escolhidos e cobertura das mudanças | Os mesmos testes, sem a análise estática, só com o rótulo `pronto-para-integrar` e fora do rascunho |
| PR que muda pacotes, `tsconfig*`, CI, executor de testes ou cópia do build, PR para main, ou sem gravação válida | Suíte completa | Suíte completa |
| Depois de cada merge na develop | Suíte completa e gravação | Suíte completa e gravação |

Um teste entra na escolha quando usou um arquivo alterado, listou uma pasta onde algo apareceu ou sumiu, é novo ou inicia um processo que a gravação não acompanha. Na dúvida, roda tudo. A [decisão](../arquitetura/decisoes/2026-12-25-ci-testes-da-mudanca.md) explica a gravação e os limites.

Cada workflow termina em uma aprovação, `Aprovação` e `Aprovação Windows`. O Windows só exige a análise estática no modo completo. Ela falha se um trabalho exigido falhar, for cancelado, pulado ou não existir, ou se algum arquivo de teste do plano não rodar exatamente uma vez, sem testes pulados. Se a última execução completa da develop falhou, `npm run integrar` recusa novos merges até o conserto. Antes de integrar, coloque o rótulo `pronto-para-integrar` no PR. A execução no Linux mede a [cobertura das mudanças](../engenharia/cobertura.md). O comando local `npm run check` reúne os controles estáticos e a suíte. O perfil `npm run gates:release` acrescenta o exemplo. Confira o [relatório de verificações](../engenharia/controles.md). Em texto isolado é dispensável repetir a suíte completa localmente. O validador das skills confere nomes, descrições em uma linha, corpos e links locais das entradas e da governança. O conteúdo funcional precisa ser exercitado.

Revise os [limites de engenharia](../engenharia/qualidade.md) e as responsabilidades de cada arquivo. Confira se a alteração preserva a força dos testes, das validações de entrada e do fluxo de CI. O registro de dívida só pode diminuir após sua adoção.

Outro agente recebe o pedido, o diff e a revisão exata. Deve conferir riscos, limites de autorização, falhas, testes frágeis e documentação. O agente revisor só lê e informa achados com arquivo, impacto e condição de reprodução. Corrija pendências, repita os testes relevantes e peça nova revisão do que mudou. Um agente sem contexto anterior é preferível em comparações cegas.

O responsável registra tentativas vazias e falhas de infraestrutura. Não contabilize como aprovados casos ignorados ou que não foram executados. A aprovação da CI não comprova ganho de qualidade de uma estratégia de investigação.
