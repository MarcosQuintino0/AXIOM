# Critérios de integração

| Mudança | Evidência antes de integrar |
|---|---|
| Texto isolado | Conferência das instruções e links. O próprio autor pode revisar. |
| Correção | Reprodução anterior, teste direcionado, suíte completa e revisão independente. |
| Skill | Validação do contrato, pedido que deve ativá-la e outro que não deve, simulação funcional e revisão independente. |
| Arquitetura ou processo | Cenário válido e tentativas inválidas, compatibilidade, comparação anterior, suíte completa e revisão independente. |
| Descoberta de defeitos | Acrescente [experimento controlado](experimentos.md) quando o comportamento de descoberta mudar. |

A CI executa `npm test` e `npm run validar:skills` em todos os PRs para as duas branches, inclusive documentação. Em texto isolado é dispensável repetir a suíte completa localmente. A verificação estática confere nomes, descrição simples em uma linha, corpo e links locais das entradas e da governança. O conteúdo funcional precisa ser exercitado.

Outro agente recebe o pedido, o diff e a revisão exata. Deve conferir riscos, limites de autorização, falhas, testes frágeis e documentação. O agente revisor só lê e informa achados com arquivo, impacto e condição de reprodução. Corrija pendências, repita os testes relevantes e peça nova revisão do que mudou. Um agente sem contexto anterior é preferível em comparações cegas.

O responsável registra tentativas vazias e falhas de infraestrutura. Não contabilize como aprovados casos ignorados ou que não foram executados. A aprovação da CI não comprova ganho de qualidade de uma estratégia de investigação.
