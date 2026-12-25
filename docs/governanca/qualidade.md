# Critérios de integração

| Mudança | Evidência antes de integrar |
|---|---|
| Texto isolado | Conferência das instruções e links. O próprio autor pode revisar. |
| Correção | Reprodução anterior, teste direcionado, suíte completa e revisão independente. |
| Skill | Validação do contrato, pedido que deve ativá-la e outro que não deve, simulação funcional e revisão independente. |
| Arquitetura ou processo | Cenário válido e tentativas inválidas, compatibilidade, comparação anterior, suíte completa e revisão independente. |
| Descoberta de defeitos | Acrescente [experimento controlado](experimentos.md) quando o comportamento de descoberta mudar, mesmo em correção. |

## Como a CI decide o que rodar

O trabalho Plano lê os arquivos alterados e usa a versão do script da base do PR, para o próprio PR não relaxar a regra.

| Mudança | Linux | Windows |
| --- | --- | --- |
| Só `.md` | Verificadores de documentos e os testes que leem documentos | Aprovado sem suíte |
| Código em rascunho | Estática e testes ligados à mudança (todos, se não der para saber) | Não roda |
| Código pronto | Suíte completa em até 6 partes, com cobertura | Só com o rótulo `pronto-para-integrar` |
| Configuração, pacotes, CI, scripts, `src/core`, `src/contracts`, `tests/support`, caminho desconhecido ou PR para main | Completo | Completo |
| Depois de cada merge na develop | Completo | Não roda |

Cada workflow termina em uma aprovação, `Aprovação` e `Aprovação Windows`. Ela falha se um trabalho exigido pelo plano falhar, for cancelado, pulado ou não existir, ou se algum arquivo de teste não rodar exatamente uma vez, sem testes pulados. A árvore integrada é a mesma testada no PR, porque a integração exige a branch em dia com a develop. Por isso a execução depois do merge é só uma rede de segurança no Linux. Antes de integrar, coloque o rótulo `pronto-para-integrar` no PR. A execução no Linux mede a [cobertura das mudanças](../engenharia/cobertura.md). O comando local `npm run check` reúne os controles estáticos e a suíte. O perfil `npm run gates:release` acrescenta o exemplo. Confira o [relatório de verificações](../engenharia/controles.md). Em texto isolado é dispensável repetir a suíte completa localmente. O validador das skills confere nomes, descrições em uma linha, corpos e links locais das entradas e da governança. O conteúdo funcional precisa ser exercitado.

Revise os [limites de engenharia](../engenharia/qualidade.md) e as responsabilidades de cada arquivo. Confira se a alteração preserva a força dos testes, das validações de entrada e do fluxo de CI. O registro de dívida só pode diminuir após sua adoção.

Outro agente recebe o pedido, o diff e a revisão exata. Deve conferir riscos, limites de autorização, falhas, testes frágeis e documentação. O agente revisor só lê e informa achados com arquivo, impacto e condição de reprodução. Corrija pendências, repita os testes relevantes e peça nova revisão do que mudou. Um agente sem contexto anterior é preferível em comparações cegas.

O responsável registra tentativas vazias e falhas de infraestrutura. Não contabilize como aprovados casos ignorados ou que não foram executados. A aprovação da CI não comprova ganho de qualidade de uma estratégia de investigação.
