# Núcleo

```mermaid
flowchart LR
  Missao["mission.json"] --> Politica["src/core/policy.ts"] --> Sessao["src/core/session"] --> Estado[".qa"]
```

| Aspecto | Descrição |
| --- | --- |
| Finalidade | Política comum de sessão, limites de execução, persistência e estado. |
| Fora | Regras de uma área de QA, adaptadores de produto e apresentação. Adaptadores por produto em `core/products/` são rejeitados. |
| Entradas | Missão, estado anterior e pedidos das camadas superiores. |
| Saídas | Contexto validado, transações e registros persistidos. |
| Dependências | `core` e `contracts`. |
| Permissões | Lê a missão e grava a área de QA. Nunca acessa produtos. |
| Falhas | Rejeita a entrada antes de gravar. Uma transação interrompida preserva o arquivo anterior. |
| Testes | `tests/unit` e `tests/contracts` com sessões sintéticas, retomada e concorrência. |
| Evidências | Histórico e estado em `.qa`. |
| Custo | Baixo, mas toda mudança afeta todas as áreas. |
| Reversão | Novo PR com leitura compatível dos estados já gravados. Mudanças de contrato exigem ADR. |
